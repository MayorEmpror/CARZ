import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import { createServer } from "http";
import { Server, DefaultEventsMap } from "socket.io";
import { Pool } from "pg";
import { computeEta } from "../lib/hire/tracking";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const httpServer = createServer();

// ---------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------
interface AuthedUser {
  user_id: number;
  full_name: string;
}

// Socket.IO's fourth generic carries per-connection data. Using the generic
// (instead of augmenting Socket.data) avoids conflicting with the library's
// own SocketData type.
interface AuthedSocketData {
  user: AuthedUser;
}

const codespaceOrigin =
  process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
    ? `https://${process.env.CODESPACE_NAME}-${process.env.PORT || 3000}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
    : null;

const allowedOrigins = [
  ...(process.env.CORS_ORIGINS || process.env.NEXT_PUBLIC_APP_URL || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  ...(codespaceOrigin ? [codespaceOrigin] : []),
];

const io = new Server<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  AuthedSocketData
>(httpServer, {
  cors: {
    origin: (origin, callback) => {
      // Allow native mobile clients (no Origin header), Codespaces preview origins,
      // and explicitly configured origins.
      if (
        !origin ||
        allowedOrigins.includes("*") ||
        allowedOrigins.includes(origin) ||
        origin.endsWith(".app.github.dev") ||
        origin.endsWith(".githubpreview.dev")
      ) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  },
});

// ---------------------------------------------------------------------
// Resolve a session cookie value -> real user, straight from Postgres.
//
// Your `sessions` table:
//   session_id  UUID PK   (this IS the value stored in the session_id cookie)
//   user_id     INT
//   expires_at  TIMESTAMP
//   created_at  TIMESTAMP
//
// So the "token" the client hands us in the socket handshake is really
// just the session_id UUID — we look it up directly, no separate token
// column involved.
// ---------------------------------------------------------------------
async function getUserFromToken(sessionId: string | undefined): Promise<AuthedUser | null> {
  if (!sessionId) return null;

  const result = await pool.query(
    `
    SELECT u.user_id, u.full_name
    FROM sessions s
    JOIN users u ON u.user_id = s.user_id
    WHERE s.session_id = $1
      AND s.expires_at > NOW()
    `,
    [sessionId]
  );

  return result.rows[0] ?? null;
}

// ---------------------------------------------------------------------
// Auth middleware — runs once per connection, before "connection" fires.
// The client sends its session token in the handshake (see lib/socket.ts
// on the frontend). Reject the connection outright if it doesn't
// resolve to a real, non-expired session.
// ---------------------------------------------------------------------
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token as string | undefined;
    const user = await getUserFromToken(token);

    if (!user) {
      return next(new Error("Unauthorized"));
    }

    socket.data.user = user;
    next();
  } catch (err) {
    console.error("[socket auth]", err);
    next(new Error("Auth error"));
  }
});

// ---------------------------------------------------------------------
// Authorization: is this user actually part of this conversation?
// Checked against conversation_members on every join/send — without
// this, anyone who knows a conversation ID could read/post into it.
// ---------------------------------------------------------------------
async function userBelongsToConversation(userId: number, conversationId: number): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
    [conversationId, userId]
  );
  const allowed = (result.rowCount ?? 0) > 0;
  // Temporary debug log — remove once this is confirmed working.
  console.log(`[membership check] user_id=${userId} conversation_id=${conversationId} -> ${allowed}`);
  return allowed;
}

// ---------------------------------------------------------------------
// Presence tracking & trip-tracking throttles (in-memory — fine for a
// single server instance; move to Redis if running multiple instances).
// ---------------------------------------------------------------------
const onlineUsers = new Map<number, Set<string>>();
const tripLastBroadcastMs = new Map<number, number>();
const tripLastPersistMs = new Map<number, number>();

interface TripAccessRow {
  order_id: number;
  customer_id: number;
  assigned_driver_id: number | null;
  dropoff_latitude: string;
  dropoff_longitude: string;
  status: string;
}

async function getTripAccess(orderId: number): Promise<TripAccessRow | null> {
  if (!Number.isInteger(orderId) || orderId <= 0) return null;
  const result = await pool.query<TripAccessRow>(
    `SELECT order_id, customer_id, assigned_driver_id, dropoff_latitude, dropoff_longitude, status
     FROM hire_orders
     WHERE order_id = $1`,
    [orderId]
  );
  return result.rows[0] ?? null;
}

function markOnline(userId: number, socketId: string) {
  if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
  onlineUsers.get(userId)!.add(socketId);
}
function markOffline(userId: number, socketId: string) {
  const set = onlineUsers.get(userId);
  if (!set) return;
  set.delete(socketId);
  if (set.size === 0) onlineUsers.delete(userId);
}

io.on("connection", (socket) => {
  const user = socket.data.user;
  console.log(`[socket] ${user.full_name} (user_id=${user.user_id}) connected — ${socket.id}`);

  markOnline(user.user_id, socket.id);
  socket.broadcast.emit("user-online", user.user_id);

  // --- join / leave -----------------------------------------------
  socket.on("join-conversation", async (conversationId: number) => {
    const allowed = await userBelongsToConversation(user.user_id, conversationId);
    if (!allowed) {
      socket.emit("chat-error", { message: "You are not part of this conversation." });
      return;
    }
    socket.join(`conversation-${conversationId}`);
  });

  socket.on("leave-conversation", (conversationId: number) => {
    socket.leave(`conversation-${conversationId}`);
  });

  // --- send message --------------------------------------------------
  // Note: the payload no longer includes senderId or username. The
  // server already knows who's sending (socket.data.user), from the
  // authenticated handshake — trusting a client-supplied sender would
  // let anyone impersonate anyone else.
  socket.on(
    "send-message",
    async (data: { conversationId: number; content: string; clientTempId?: string }) => {
      try {
        const content = data.content?.trim();
        if (!content) return;

        const allowed = await userBelongsToConversation(user.user_id, data.conversationId);
        if (!allowed) {
          socket.emit("chat-error", { message: "You are not part of this conversation." });
          return;
        }

        const result = await pool.query(
          `
          WITH inserted AS (
            INSERT INTO messages (conversation_id, sender_id, content)
            VALUES ($1, $2, $3)
            RETURNING *
          )
          SELECT inserted.*, u.full_name AS username
          FROM inserted
          JOIN users u ON u.user_id = inserted.sender_id
          `,
          [data.conversationId, user.user_id, content]
        );

        // clientTempId is never stored in the DB — it only exists so the
        // ORIGINAL sender's browser can match this confirmed message back
        // to the optimistic one it already rendered, and swap it in.
        // Everyone else in the room just ignores this extra field.
        const message = { ...result.rows[0], clientTempId: data.clientTempId ?? null };
        io.to(`conversation-${data.conversationId}`).emit("new-message", message);
      } catch (err) {
        console.error("[send-message]", err);
        socket.emit("chat-error", { message: "Failed to send message.", clientTempId: data.clientTempId ?? null });
      }
    }
  );

  // --- typing ----------------------------------------------------
  socket.on("typing", (conversationId: number) => {
    socket.to(`conversation-${conversationId}`).emit("typing", {
      conversationId,
      userId: user.user_id,
      username: user.full_name,
    });
  });

  socket.on("stop-typing", (conversationId: number) => {
    socket.to(`conversation-${conversationId}`).emit("stop-typing", {
      conversationId,
      userId: user.user_id,
    });
  });

  // --- live trip tracking ----------------------------------------
  socket.on("trip:join", async (rawOrderId: number) => {
    const orderId = Number(rawOrderId);
    const trip = await getTripAccess(orderId);
    if (!trip) {
      socket.emit("trip:error", { message: "Trip not found." });
      return;
    }

    const isCustomer = Number(trip.customer_id) === Number(user.user_id);
    const isDriver =
      trip.assigned_driver_id != null &&
      Number(trip.assigned_driver_id) === Number(user.user_id);

    if (!isCustomer && !isDriver) {
      socket.emit("trip:error", { message: "You are not authorized to view this trip." });
      return;
    }

    socket.join(`trip:${orderId}`);
    socket.emit("trip:joined", { orderId, role: isDriver ? "driver" : "customer" });
  });

  socket.on("trip:leave", (rawOrderId: number) => {
    const orderId = Number(rawOrderId);
    if (Number.isInteger(orderId) && orderId > 0) {
      socket.leave(`trip:${orderId}`);
    }
  });

  socket.on(
    "trip:location",
    async (payload: {
      orderId: number;
      lat: number;
      lng: number;
      speed?: number | null;
      heading?: number | null;
    }) => {
      try {
        const orderId = Number(payload.orderId);
        const lat = Number(payload.lat);
        const lng = Number(payload.lng);
        const speed =
          payload.speed != null && Number.isFinite(Number(payload.speed))
            ? Number(payload.speed)
            : null;
        const heading =
          payload.heading != null && Number.isFinite(Number(payload.heading))
            ? Number(payload.heading)
            : null;

        if (!Number.isInteger(orderId) || orderId <= 0) return;
        if (!Number.isFinite(lat) || lat < -90 || lat > 90) return;
        if (!Number.isFinite(lng) || lng < -180 || lng > 180) return;

        // Throttle broadcasts to at most 1 update/sec per order.
        const now = Date.now();
        const lastBroadcast = tripLastBroadcastMs.get(orderId) ?? 0;
        if (now - lastBroadcast < 950) return;

        const trip = await getTripAccess(orderId);
        if (!trip) {
          socket.emit("trip:error", { message: "Trip not found." });
          return;
        }

        if (
          trip.assigned_driver_id == null ||
          Number(trip.assigned_driver_id) !== Number(user.user_id)
        ) {
          socket.emit("trip:error", { message: "Only the assigned driver can publish location updates." });
          return;
        }

        tripLastBroadcastMs.set(orderId, now);

        const destination = {
          lat: Number(trip.dropoff_latitude),
          lng: Number(trip.dropoff_longitude),
        };
        const { remainingKm, etaMin } = computeEta({ lat, lng }, destination);
        const recordedAt = new Date(now).toISOString();

        // Persist to Postgres at most once every 5 seconds per order.
        const lastPersist = tripLastPersistMs.get(orderId) ?? 0;
        if (now - lastPersist >= 5000) {
          tripLastPersistMs.set(orderId, now);
          await pool.query(
            `INSERT INTO trip_locations (order_id, driver_id, lat, lng, speed, heading, recorded_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [orderId, user.user_id, lat, lng, speed, heading, recordedAt]
          );
          await pool.query(
            `UPDATE hire_orders
             SET last_lat = $2, last_lng = $3, last_seen_at = $4
             WHERE order_id = $1`,
            [orderId, lat, lng, recordedAt]
          );
        }

        io.to(`trip:${orderId}`).emit("trip:location", {
          orderId,
          driverId: user.user_id,
          lat,
          lng,
          speed,
          heading,
          recordedAt,
          remainingKm,
          etaMin,
        });
      } catch (err) {
        console.error("[trip:location]", err);
        socket.emit("trip:error", { message: "Failed to publish location update." });
      }
    }
  );

  // --- disconnect --------------------------------------------------
  socket.on("disconnect", () => {
    markOffline(user.user_id, socket.id);
    console.log(`[socket] ${user.full_name} disconnected — ${socket.id}`);
    if (!onlineUsers.has(user.user_id)) {
      socket.broadcast.emit("user-offline", user.user_id);
    }
  });
});

const PORT = process.env.SOCKET_PORT ? Number(process.env.SOCKET_PORT) : 3001;
const HOST = process.env.SOCKET_HOST || "0.0.0.0";
httpServer.listen(PORT, HOST, () => {
  console.log(`Socket server running on ${HOST}:${PORT}`);
});