import type { Pool, PoolClient } from "pg";
import pool from "../db";
import type {
  TripEventRecord,
  TripNotificationKind,
  TripNotificationRecord,
} from "./types";

type Queryable = Pool | PoolClient;

export interface CreateTripNotificationInput {
  userId: number;
  orderId?: number | null;
  rentalId?: number | null;
  kind: TripNotificationKind;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface CreateTripEventInput {
  orderId: number;
  actorId?: number | null;
  eventType: string;
  message: string;
  metadata?: Record<string, unknown>;
}

/**
 * Insert a lifecycle event into trip_events for live trip timelines and audits.
 */
export async function recordTripEvent(
  input: CreateTripEventInput,
  db: Queryable = pool,
): Promise<TripEventRecord> {
  const { rows } = await db.query<TripEventRecord>(
    `INSERT INTO trip_events (order_id, actor_id, event_type, message, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     RETURNING id, order_id, actor_id, event_type, message, metadata, created_at`,
    [
      input.orderId,
      input.actorId ?? null,
      input.eventType,
      input.message,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return rows[0];
}

/**
 * Persist a trip/rental notification and publish it over PostgreSQL
 * LISTEN/NOTIFY so the standalone Socket.IO server relays it to connected web
 * and Capacitor mobile clients within milliseconds.
 *
 * Also dispatches an optional remote push hook when FCM_SERVER_KEY or
 * PUSH_WEBHOOK_URL is configured (safe no-op otherwise).
 */
export async function createTripNotification(
  input: CreateTripNotificationInput,
  db: Queryable = pool,
): Promise<TripNotificationRecord> {
  const payloadData = {
    ...(input.data ?? {}),
    ...(input.orderId ? { route: (input.data?.route as string | undefined) ?? `/trips/${input.orderId}` } : {}),
  };

  const { rows } = await db.query<TripNotificationRecord>(
    `INSERT INTO trip_notifications (user_id, order_id, rental_id, kind, title, body, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     RETURNING id, user_id, order_id, rental_id, kind, title, body, data, read_at, created_at`,
    [
      input.userId,
      input.orderId ?? null,
      input.rentalId ?? null,
      input.kind,
      input.title,
      input.body,
      JSON.stringify(payloadData),
    ],
  );

  const notification = rows[0];

  // pg_notify is transactional: if the caller rolls back its transaction,
  // Postgres discards the notification automatically so clients never receive
  // phantom alerts for failed writes.
  await db.query(`SELECT pg_notify('trip_notifications', $1)`, [
    JSON.stringify({
      ...notification,
      id: Number(notification.id),
    }),
  ]);

  // Fire-and-forget remote push (only runs when running outside a transaction
  // or after commit; non-fatal on failure so booking/tracking never blocks).
  if (db === pool) {
    void dispatchRemotePush(notification).catch(() => {});
  }

  return {
    ...notification,
    id: Number(notification.id),
  };
}

/**
 * Optional remote push fan-out for backgrounded/closed mobile devices.
 * Supports either:
 *   - PUSH_WEBHOOK_URL (recommended: generic HTTPS push relay / FCM v1 proxy)
 *   - FCM_SERVER_KEY   (legacy FCM server key fallback)
 */
export async function dispatchRemotePush(
  notification: TripNotificationRecord,
): Promise<void> {
  const webhookUrl = process.env.PUSH_WEBHOOK_URL;
  const fcmKey = process.env.FCM_SERVER_KEY;
  if (!webhookUrl && !fcmKey) return;

  const { rows } = await pool.query<{ token: string; platform: string }>(
    `SELECT token, platform FROM device_push_tokens WHERE user_id = $1`,
    [notification.user_id],
  );
  if (rows.length === 0) return;

  if (webhookUrl) {
    await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.PUSH_WEBHOOK_SECRET
          ? { Authorization: `Bearer ${process.env.PUSH_WEBHOOK_SECRET}` }
          : {}),
      },
      body: JSON.stringify({
        tokens: rows,
        notification: {
          title: notification.title,
          body: notification.body,
          data: {
            kind: notification.kind,
            orderId: notification.order_id,
            rentalId: notification.rental_id,
            ...(notification.data ?? {}),
          },
        },
      }),
    });
    return;
  }

  if (fcmKey) {
    await fetch("https://fcm.googleapis.com/fcm/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `key=${fcmKey}`,
      },
      body: JSON.stringify({
        registration_ids: rows.map((r) => r.token),
        priority: "high",
        notification: {
          title: notification.title,
          body: notification.body,
          sound: "default",
        },
        data: {
          kind: notification.kind,
          orderId: String(notification.order_id ?? ""),
          rentalId: String(notification.rental_id ?? ""),
          route: String(notification.data?.route ?? `/trips`),
        },
      }),
    });
  }
}
