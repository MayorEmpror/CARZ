import { useEffect, useState } from "react";
import { Check, Navigation, RefreshCw, X } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatCurrency } from "../lib/format";
import { hapticLight, hapticSuccess } from "../lib/native";
import type { DriverInboxItem } from "../types";

interface DriverTabProps {
  serverUrl: string;
  sessionId: string;
  onOpenTrip: (orderId: number) => void;
}

export default function DriverTab({ serverUrl, sessionId, onOpenTrip }: DriverTabProps) {
  const [items, setItems] = useState<DriverInboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  async function loadInbox() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ notifications: DriverInboxItem[] }>(
        serverUrl,
        "/api/hire/notifications",
        { token: sessionId },
      );
      setItems(res.notifications ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Switch to a driver account to view jobs.");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadInbox();
  }, [serverUrl, sessionId]);

  async function respond(orderId: number, status: "accepted" | "rejected") {
    setBusyId(orderId);
    setError(null);
    void hapticLight();
    try {
      await apiRequest(serverUrl, `/api/hire/orders/${orderId}/offers`, {
        method: "POST",
        token: sessionId,
        body: { status },
      });
      await hapticSuccess();
      await loadInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not respond to ride request.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex h-full flex-col bg-[#09090b]">
      <div
        className="flex items-center justify-between border-b border-white/10 px-4 pb-3"
        style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
      >
        <div>
          <h1 className="text-xl font-bold tracking-tight">Driver Hub</h1>
          <p className="text-xs text-neutral-400">Incoming ride requests &amp; assigned jobs</p>
        </div>
        <button
          type="button"
          onClick={() => void loadInbox()}
          className="rounded-full border border-white/10 bg-neutral-900 p-2 text-neutral-300"
        >
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-24 pt-4">
        {error && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            {error}
          </p>
        )}

        {!loading && items.length === 0 && !error && (
          <p className="py-12 text-center text-sm text-neutral-500">
            No ride requests in your area right now.
          </p>
        )}

        {items.map((item) => (
          <div
            key={item.notification_id}
            className="rounded-2xl border border-white/10 bg-neutral-900/75 p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-white">
                  Order #{item.order_id} ·{" "}
                  <span className="capitalize text-emerald-400">{item.order_status}</span>
                </p>
                <p className="text-[11px] text-neutral-400">{item.customer_name}</p>
              </div>
              <p className="text-sm font-bold text-white">
                {formatCurrency(item.total_fare, "€", 2)}
              </p>
            </div>

            <div className="mt-2.5 space-y-1 text-xs text-neutral-300">
              <div className="flex items-center gap-2 truncate">
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                <span className="truncate">{item.pickup_label}</span>
              </div>
              <div className="flex items-center gap-2 truncate">
                <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
                <span className="truncate">{item.dropoff_label}</span>
              </div>
            </div>

            <div className="mt-3 flex gap-2">
              {item.order_status === "pending" ? (
                <>
                  <button
                    type="button"
                    disabled={busyId === item.order_id}
                    onClick={() => void respond(item.order_id, "accepted")}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-500 py-2 text-xs font-bold text-black disabled:opacity-50"
                  >
                    <Check size={13} />
                    {item.my_offer_status === "accepted" ? "Offered" : "Accept"}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.order_id}
                    onClick={() => void respond(item.order_id, "rejected")}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 px-4 py-2 text-xs text-neutral-300"
                  >
                    <X size={13} />
                    Decline
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenTrip(item.order_id)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white py-2 text-xs font-bold text-black"
                >
                  <Navigation size={13} />
                  Open Live Trip / Drive
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
