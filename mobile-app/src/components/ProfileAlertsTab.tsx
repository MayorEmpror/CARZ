import { useEffect, useState } from "react";
import {
  BellRing,
  Car,
  CheckCheck,
  Clock,
  LogOut,
  Send,
  Server,
  UserCheck,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatCurrency } from "../lib/format";
import { hapticLight, hapticSuccess } from "../lib/native";
import type { AppUser, RentalSummary, TripNotification, UserRole } from "../types";

interface ProfileAlertsTabProps {
  serverUrl: string;
  sessionId: string;
  user: AppUser;
  notifications: TripNotification[];
  unreadCount: number;
  alertPerm: "granted" | "denied" | "prompt";
  onEnableAlerts: () => Promise<void>;
  onTestAlert: () => Promise<void>;
  onMarkRead: (id: number) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onOpenTrip: (orderId: number) => void;
  onChangeServerUrl: (url: string) => Promise<void>;
  onRoleSwitched: (newSessionId: string, newUser: AppUser) => void;
  onLogout: () => Promise<void>;
}

export default function ProfileAlertsTab({
  serverUrl,
  sessionId,
  user,
  notifications,
  unreadCount,
  alertPerm,
  onEnableAlerts,
  onTestAlert,
  onMarkRead,
  onMarkAllRead,
  onOpenTrip,
  onChangeServerUrl,
  onRoleSwitched,
  onLogout,
}: ProfileAlertsTabProps) {
  const [draftServer, setDraftServer] = useState(serverUrl);
  const [serverMsg, setServerMsg] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [rentals, setRentals] = useState<Array<RentalSummary & { holdExpiresAt?: string | null }>>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (user.role !== "customer") return;
    let active = true;
    apiRequest<{ rentals: Array<RentalSummary & { holdExpiresAt?: string | null }> }>(
      serverUrl,
      "/api/rentals/mine",
      { token: sessionId },
    )
      .then((res) => {
        if (active) setRentals(res.rentals ?? []);
      })
      .catch(() => {});
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(tick);
    };
  }, [serverUrl, sessionId, user.role]);

  async function saveServer() {
    setServerMsg("Pinging…");
    try {
      const res = await apiRequest<{ ok: boolean }>(draftServer, "/api/health");
      if (!res.ok) throw new Error("Unreachable");
      await onChangeServerUrl(draftServer);
      setServerMsg("Saved & connected ✓");
    } catch {
      setServerMsg("Could not reach /api/health");
    }
  }

  async function switchRole(targetRole: UserRole) {
    if (targetRole === user.role || switching) return;
    setSwitching(true);
    void hapticLight();
    try {
      const res = await apiRequest<{
        success: boolean;
        sessionId?: string;
        user?: AppUser;
        message?: string;
      }>(serverUrl, "/api/switchUser", {
        method: "POST",
        token: sessionId,
        body: { targetRole },
      });
      if (res.success && res.sessionId && res.user) {
        await hapticSuccess();
        onRoleSwitched(res.sessionId, res.user);
      } else {
        setServerMsg(res.message ?? `No ${targetRole} account linked to this email.`);
      }
    } catch (err) {
      setServerMsg(err instanceof Error ? err.message : "Could not switch role.");
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div
      className="h-full overflow-y-auto bg-[#09090b] px-4 pb-24"
      style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
    >
      <h1 className="text-xl font-bold tracking-tight">Alerts &amp; Account</h1>

      {/* Profile Card */}
      <div className="mt-4 rounded-2xl border border-white/10 bg-neutral-900/75 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20 text-base font-bold text-emerald-300">
            {user.full_name[0]?.toUpperCase() ?? "U"}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-white">{user.full_name}</p>
            <p className="truncate text-xs text-neutral-400">{user.email}</p>
          </div>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold capitalize text-emerald-300">
            {user.role}
          </span>
        </div>

        <div className="mt-3 flex items-center gap-1.5 border-t border-white/10 pt-3">
          <UserCheck size={12} className="text-neutral-500" />
          <span className="text-[11px] text-neutral-400">Switch role:</span>
          {(["customer", "driver", "owner"] as UserRole[]).map((r) => (
            <button
              key={r}
              type="button"
              disabled={switching}
              onClick={() => void switchRole(r)}
              className={`rounded-lg px-2 py-1 text-[11px] capitalize ${
                user.role === r
                  ? "bg-white font-semibold text-black"
                  : "bg-white/5 text-neutral-300"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Booked cars + live hold timer */}
      {user.role === "customer" && rentals.length > 0 && (
        <div className="mt-4 rounded-2xl border border-white/10 bg-neutral-900/75 p-4">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white">
            <Car size={13} className="text-emerald-400" />
            Your booked cars
          </p>
          <div className="space-y-2">
            {rentals.slice(0, 3).map((r) => {
              const isHold = r.status === "pending" || r.status === "payment_pending";
              const diffSec = r.holdExpiresAt
                ? Math.floor((new Date(r.holdExpiresAt).getTime() - nowMs) / 1000)
                : 0;
              const mins = Math.max(0, Math.floor(diffSec / 60));
              const secs = Math.max(0, diffSec % 60);
              return (
                <div
                  key={r.rentalId}
                  className={`rounded-xl border p-3 text-xs ${
                    isHold
                      ? "border-amber-400/30 bg-amber-500/10"
                      : "border-white/10 bg-black/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate font-semibold text-white">
                      {r.make} {r.model}
                    </p>
                    <span className="shrink-0 font-semibold text-white">
                      {formatCurrency(r.totalAmount, "€", 2)}
                    </span>
                  </div>
                  {isHold ? (
                    <>
                      <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-200">
                        <Clock size={11} />
                        {diffSec > 0
                          ? `Hold expires in ${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
                          : "Hold expired — releasing automatically"}
                      </p>
                      <p className="mt-1 text-[10px] leading-snug text-neutral-300">
                        Pay within 10 min or the hold releases. Charged in error? Submit a rebuttal from Trips &amp; Rentals.
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 text-[10.5px] capitalize text-emerald-300">
                      {r.status.replace("_", " ")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Trip Notifications */}
      <div className="mt-4 rounded-2xl border border-white/10 bg-neutral-900/75">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-xs font-semibold text-white">
              Trip alerts {unreadCount > 0 ? `(${unreadCount})` : ""}
            </p>
            <p className="text-[10px] text-neutral-400">Device banner permission: {alertPerm}</p>
          </div>
          <div className="flex gap-1.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[10px]"
              >
                <CheckCheck size={11} />
                Read
              </button>
            )}
            <button
              type="button"
              onClick={() => void onTestAlert()}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-300"
            >
              <Send size={10} />
              Test
            </button>
          </div>
        </div>

        {alertPerm !== "granted" && (
          <button
            type="button"
            onClick={() => void onEnableAlerts()}
            className="flex w-full items-center gap-2 border-b border-white/10 bg-emerald-500/10 px-4 py-2.5 text-left text-xs text-emerald-300"
          >
            <BellRing size={14} />
            Enable native phone notifications
          </button>
        )}

        <div className="max-h-72 divide-y divide-white/[0.06] overflow-y-auto">
          {notifications.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-neutral-500">No alerts yet.</p>
          ) : (
            notifications.slice(0, 20).map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  if (!n.read_at) void onMarkRead(n.id);
                  if (n.order_id) onOpenTrip(n.order_id);
                }}
                className={`flex w-full items-start gap-2.5 px-4 py-3 text-left ${
                  !n.read_at ? "bg-emerald-500/[0.05]" : ""
                }`}
              >
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                    !n.read_at ? "bg-emerald-400" : "bg-transparent"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-white">{n.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-neutral-400">{n.body}</p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Server URL */}
      <div className="mt-4 space-y-2 rounded-2xl border border-white/10 bg-neutral-900/75 p-4">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-white">
          <Server size={13} className="text-emerald-400" />
          Backend Server
        </p>
        <input
          type="url"
          autoCapitalize="none"
          value={draftServer}
          onChange={(e) => setDraftServer(e.target.value)}
          className="w-full rounded-xl border border-white/10 bg-black px-3 py-2 text-xs text-white"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[11px] text-neutral-400">{serverMsg ?? "Live API endpoint"}</span>
          <button
            type="button"
            onClick={() => void saveServer()}
            className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-black"
          >
            Save &amp; Ping
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => void onLogout()}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 py-3 text-xs font-semibold text-red-300"
      >
        <LogOut size={14} />
        Sign out
      </button>
    </div>
  );
}
