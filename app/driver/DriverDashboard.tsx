'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { Map as LeafletMap } from 'leaflet';
import {
  getDriverInbox,
  getDriverOrder,
  markNotificationRead,
  respondToHireOrder,
} from '@/lib/api/hire';
import type { DriverNotification, HireOrder } from '@/lib/types';
import type { SearchPoint } from '../showroom/[id]/services/Maps';

/**
 * ─────────────────────────────────────────────────────────────────────────
 * THE DRIVER DASHBOARD  (/driver)
 * ─────────────────────────────────────────────────────────────────────────
 * The receiving end of the hire flow. A customer publishes a ride request on the
 * Hire tab, the server writes a driver_notifications row for every driver, and
 * this screen is where that lands.
 *
 * The flow it implements, end to end:
 *
 *   1. THE INBOX — every ride request this driver was notified about, newest
 *      first, with an unread badge. Requests whose order is already taken or
 *      cancelled stay in the list but greyed out, because a driver needs to see
 *      that a job they were offered is gone; silently dropping rows would make
 *      the list look unreliable.
 *   2. THE MAP — selecting a request draws its route on the real map (shared
 *      with the showroom, so the driver sees exactly the geometry the customer
 *      saw) and shows the distance, duration and the quoted fare.
 *   3. ACCEPT / DECLINE — accepting records an OFFER, not the job. Several
 *      drivers can accept the same request; the customer then picks one. This is
 *      the key difference from carpooling, where accepting an applicant takes
 *      the seat immediately.
 *
 * The map is imported from the showroom's services folder rather than
 * duplicated. Same reasoning as CarpoolPanel sharing the showroom's map: two
 * copies of a Leaflet wrapper would be two copies of the tile-filter hack, the
 * OSRM fetch and the mount-invalidation workaround, and they would drift.
 * ─────────────────────────────────────────────────────────────────────────
 */

// Leaflet touches `window`, so it can only load in the browser.
const TripMap = dynamic(() => import('../showroom/[id]/services/Maps'), {
  ssr: false,
  loading: () => <MapFallback text="Loading map…" />,
});

export interface DriverDashboardProps {
  driverId: string;
  driverName: string;
}

type Decision = 'accepted' | 'rejected';

export default function DriverDashboard({
  driverId,
  driverName,
}: DriverDashboardProps) {
  // null = "we have no data yet", which is also the loading state. See the note
  // on CarpoolPanel's `routes` for why this isn't a separate boolean.
  const [notifications, setNotifications] = useState<DriverNotification[] | null>(
    null
  );
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  // Which request is open. Both ids are held together deliberately: the
  // notification id is needed to mark it read, the order id to fetch it, and
  // deriving one from the other inside the fetch effect would mean reading the
  // list from a ref during render. The list and the map both follow this
  // selection, so they can't disagree about which request is being reviewed.
  const [selection, setSelection] = useState<{
    notificationId: number;
    orderId: number;
  } | null>(null);

  // The selected order, fetched on open. Tagged with the notification id so a
  // selection change shows its own "loading" without the effect resetting
  // anything synchronously.
  const [order, setOrder] = useState<{
    notificationId: number;
    order: HireOrder;
  } | null>(null);
  const [orderError, setOrderError] = useState<{
    notificationId: number;
    message: string;
  } | null>(null);

  const [map, setMap] = useState<LeafletMap | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionMessage, setDecisionMessage] = useState<string | null>(null);

  // ── Load the inbox ──────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    getDriverInbox()
      .then((data) => {
        if (cancelled) return;
        setNotifications(data.notifications);
        setUnreadCount(data.unreadCount);
        setInboxError(null);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setNotifications([]);
        setInboxError(err.message || 'Failed to load your ride requests');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // ── Load the selected request, and mark it read ─────────────────────────
  useEffect(() => {
    if (selection == null) return;

    let cancelled = false;
    const { notificationId, orderId } = selection;

    getDriverOrder(orderId)
      .then((data) => {
        if (cancelled) return;
        setOrder({ notificationId, order: data });
        setOrderError(null);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setOrderError({ notificationId, message: err.message });
      });

    // Opening a request is what marks it read. Fire-and-forget: the inbox is
    // re-read after every decision anyway, and a failure here only leaves a
    // stale badge — not worth interrupting the driver over, and not worth
    // holding up the route drawing while it happens.
    void markNotificationRead(notificationId).catch(() => {
      // Deliberately swallowed — see above.
    });

    // Re-read the inbox so the badge drops as soon as the request is opened.
    // The selection carries both ids precisely so this effect doesn't have to
    // depend on the list it replaces — depending on it would re-trigger this
    // effect on every refresh, forever.
    void getDriverInbox()
      .then((data) => {
        if (cancelled) return;
        setNotifications(data.notifications);
        setUnreadCount(data.unreadCount);
      })
      .catch(() => {
        // Same reasoning: the list is already on screen; only the badge is stale.
      });

    return () => {
      cancelled = true;
    };
  }, [selection]);

  const refreshInbox = useCallback(async () => {
    try {
      const data = await getDriverInbox();
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
      setInboxError(null);
    } catch (err) {
      setInboxError(
        err instanceof Error ? err.message : 'Failed to refresh your ride requests'
      );
    }
  }, []);

  // The open order, or null while it's loading / on a stale selection. The id
  // check is what makes a slow response for a previously-opened request
  // harmless: it no longer matches the selection, so it's ignored.
  const selectedOrder =
    order != null && order.notificationId === selection?.notificationId
      ? order.order
      : null;

  // Unread requests that are still open for business — what the badge counts,
  // mirroring the server's own count so the two can't disagree.
  const openUnread = useMemo(
    () =>
      (notifications ?? []).filter(
        (n) => n.read_at == null && n.order_status === 'pending'
      ).length,
    [notifications]
  );

  // Prefer the server's count, fall back to the locally derived one. The server
  // number is authoritative but arrives with the list, so before the first
  // response this would render 0 against an empty list anyway.
  const badgeCount = notifications == null ? 0 : unreadCount || openUnread;

  // ── Accept or decline ───────────────────────────────────────────────────
  const handleDecision = async (decision: Decision) => {
    if (!selectedOrder) return;

    setDecisionError(null);
    setDecisionMessage(null);
    setDeciding(true);

    try {
      const updated = await respondToHireOrder(selectedOrder.order_id, decision);

      // Reflect the server's version of this order rather than assuming the
      // decision stuck: another driver may have been picked in the meantime, and
      // the upsert could have been rejected outright.
      setOrder((prev) =>
        prev != null && prev.order.order_id === updated.order_id
          ? { notificationId: prev.notificationId, order: updated }
          : prev
      );

      setDecisionMessage(
        decision === 'accepted'
          ? `Offer sent for order #${updated.order_id}. You'll be notified when the customer picks a driver.`
          : `Order #${updated.order_id} declined.`
      );

      await refreshInbox();
    } catch (err) {
      setDecisionError(
        err instanceof Error ? err.message : 'Failed to send your response'
      );
    } finally {
      setDeciding(false);
    }
  };

  // ── Map props ───────────────────────────────────────────────────────────
  // The route is fed to the map as a from/to pair rather than a TripRoute
  // triple, because that makes the map fetch the real driving route from OSRM —
  // the same gold polyline the customer saw when they published it. A TripRoute
  // would only draw a straight line between two markers.
  const fromPoint: SearchPoint | null = useMemo(
    () =>
      selectedOrder
        ? {
            point: {
              lat: Number(selectedOrder.pickup_latitude),
              lng: Number(selectedOrder.pickup_longitude),
            },
            label: selectedOrder.pickup_label,
          }
        : null,
    [selectedOrder]
  );

  const toPoint: SearchPoint | null = useMemo(
    () =>
      selectedOrder
        ? {
            point: {
              lat: Number(selectedOrder.dropoff_latitude),
              lng: Number(selectedOrder.dropoff_longitude),
            },
            label: selectedOrder.dropoff_label,
          }
        : null,
    [selectedOrder]
  );

  // Bad coordinates in the DB would reach Leaflet as NaN and blow up deep in its
  // internals, so they're filtered out here rather than trusted.
  const mapPointsValid =
    fromPoint != null &&
    toPoint != null &&
    Number.isFinite(fromPoint.point.lat) &&
    Number.isFinite(fromPoint.point.lng) &&
    Number.isFinite(toPoint.point.lat) &&
    Number.isFinite(toPoint.point.lng);

  const myStatus = selectedOrder?.my_offer_status ?? null;
  const isOpen = selectedOrder?.status === 'pending';
  const canDecide = selectedOrder != null && isOpen && !deciding;

  // Derived once, rather than inline in the JSX, so the "which error belongs to
  // which selection" logic exists in a single place. A tagged error from a
  // previously-opened request is ignored rather than shown against the current
  // one — the same staleness guard the `order` state gets above.
  const activeError =
    orderError != null &&
    selection != null &&
    orderError.notificationId === selection.notificationId
      ? orderError.message
      : null;

  // ── Fly the map to the open request ─────────────────────────────────────
  // Same approach as the showroom's panels: reuse the one Leaflet instance
  // instead of mounting a second map, which would drop the tile cache and flash.
  // fromPoint/toPoint above already draw the route, so this is only about
  // framing it.
  //
  // Symmetric padding: the panels used to overlay the bottom of the map and this
  // was asymmetric to shove the route clear of them. They're now a sibling
  // column, so the route is never underneath anything and plain symmetric
  // padding centres it properly.
  //
  // maxZoom caps the zoom for the same reason as the map's own FitBounds: two
  // near-identical points would otherwise zoom to maxZoom on one spot and render
  // as a featureless tile.
  useEffect(() => {
    if (!map || !mapPointsValid || !fromPoint || !toPoint) return;

    const pickup: [number, number] = [fromPoint.point.lat, fromPoint.point.lng];
    const dropoff: [number, number] = [toPoint.point.lat, toPoint.point.lng];

    map.fitBounds([pickup, dropoff], { padding: [72, 72], maxZoom: 15 });
  }, [map, mapPointsValid, fromPoint, toPoint]);

  return (
    // h-full / w-full rather than h-screen / w-screen: this now renders INSIDE
    // DriverShell's flex row, beside a fixed-width sidebar. w-screen is the
    // viewport width, so it would overflow horizontally by exactly the sidebar's
    // width and push the map off-screen. The shell already owns the viewport
    // height, so filling the parent is what we want.
    // The inbox and the map+rail are the two outer columns, sized in minmax()
    // rather than fixed pixels; inside the map+rail column the map and the
    // decision rail are split. They used to be `400px_1fr_380px`, which was fine when
    // this screen owned the whole viewport but left the map with only ~244px once
    // a 256px sidebar was added beside it — the map is the thing a driver opens
    // this screen to look at, and it was the column being squeezed.
    //
    // minmax lets each panel keep a usable floor while the map absorbs whatever
    // is left, so it grows to roughly half the work area on a normal screen
    // instead of being the leftover remainder. max-w-[1920px] and the auto
    // margins keep it centred on ultrawide displays rather than stretching the
    // columns indefinitely.
    //
    // Below xl the two-column split is the problem: at 1024-1279 the fixed
    // side columns leave the map only a few hundred pixels wide, and below lg
    // the single-column grid's h-full rows collapse to content height - the
    // map measured 120x125 in a 756x413 window. So below xl the dashboard is
    // a vertically scrolling stack: inbox (max 55vh), map (60vh, min 420px)
    // and decision rail (max 55vh). The map always has a real height. At xl
    // the two-column layout returns with narrower side columns so the map keeps the
    // width remainder.
    <div className="h-full w-full overflow-y-auto bg-black xl:overflow-hidden">
      <div className="relative z-10 mx-auto grid min-h-full max-w-[1920px] grid-cols-1 font-sans xl:h-full xl:grid-cols-[minmax(280px,320px)_minmax(0,1fr)]">
        {/* ───────────────── Inbox ───────────────── */}
        <section className="flex max-h-[55vh] min-h-0 flex-col border-b border-[#1F1F1F] bg-[#0D0D0D] xl:h-full xl:border-b-0 xl:border-r">
          <header className="shrink-0 border-b border-[#1F1F1F] px-6 pb-4 pt-6">
            <div className="mb-1 flex items-center gap-2.5">
              <h1 className="text-[22px] font-bold tracking-tight text-[#F5F5F5]">
                Ride requests
              </h1>
              {badgeCount > 0 && (
                <span className="rounded-full bg-[#8C7CFF] px-2 py-0.5 text-[11px] font-bold text-black">
                  {badgeCount} new
                </span>
              )}
            </div>
            <p className="text-[12.5px] text-[#6B6B6B]">
              Signed in as {driverName}
            </p>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            {notifications == null ? (
              <p className="text-[13px] text-[#6B6B6B]">Loading your requests…</p>
            ) : inboxError ? (
              <div className="flex flex-col gap-3">
                <p className="text-[13px] text-red-400">{inboxError}</p>
                <button
                  type="button"
                  onClick={refreshInbox}
                  className="self-start rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[12.5px] font-semibold text-[#A3A3A3] transition-colors hover:bg-white/10"
                >
                  Try again
                </button>
              </div>
            ) : notifications.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <p className="text-[13px] leading-relaxed text-[#A3A3A3]">
                  No ride requests yet. When a customer publishes one, it appears
                  here with the route and the fare.
                </p>
                <p className="mt-3 text-[12px] leading-relaxed text-[#6B6B6B]">
                  Publishing happens on the Hire tab of any car&apos;s page —{' '}
                  <Link href="/showroom" className="text-[#8C7CFF] underline">
                    browse cars
                  </Link>{' '}
                  to find one.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {notifications.map((notification) => (
                  <NotificationCard
                    key={notification.notification_id}
                    notification={notification}
                    selected={
                      notification.notification_id ===
                      selection?.notificationId
                    }
                    onSelect={() =>
                      setSelection({
                        notificationId: notification.notification_id,
                        orderId: notification.order_id,
                      })
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </section>

        {/* ───────────────── Map + decision rail ─────────────────
            The summary and decision panels are a SIBLING column of the map, not
            an overlay on top of it.

            They started as absolutely-positioned overlays (the showroom's
            pattern) and that was wrong here: stacked, the two panels came to
            ~461px tall against a ~577px map, so they covered the route
            completely. The map kept rendering correctly underneath, but the one
            thing a driver opens this screen to see was invisible. Making them a
            grid column means the map is sized by whatever is left over, so the
            route is always visible no matter how tall the panels grow — which
            they do, because the summary card grows with the customer's notes.
          */}
        <section className="grid min-h-0 grid-cols-1 xl:h-full xl:grid-cols-[1fr_340px]">
          <div className="relative h-[60vh] min-h-[420px] overflow-hidden bg-black xl:h-full xl:min-h-0">
            <div className="absolute inset-0 z-0">
              <TripMap
                route={null}
                fuelStops={[]}
                fromPoint={mapPointsValid ? fromPoint : null}
                toPoint={mapPointsValid ? toPoint : null}
                onMapReady={setMap}
              />
            </div>
          </div>

          {/* z-[1200] is deliberate and copied from the showroom: Leaflet's own
              panes and controls use z-index values up to 1000, so anything
              lower can get painted over by the map. */}
          <div className="flex max-h-[55vh] min-h-0 flex-col gap-4 overflow-y-auto border-t border-white/10 bg-[#0D0D0D] p-5 xl:h-full xl:min-h-0 xl:border-l xl:border-t-0">
            <OrderSummaryCard
              order={selectedOrder}
              loading={selection != null && !selectedOrder && activeError == null}
              error={activeError}
            />

            {selectedOrder && (
              <DecisionPanel
                order={selectedOrder}
                driverId={driverId}
                canDecide={canDecide}
                deciding={deciding}
                myStatus={myStatus}
                error={decisionError}
                message={decisionMessage}
                onDecide={handleDecision}
              />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function NotificationCard({
  notification,
  selected,
  onSelect,
}: {
  notification: DriverNotification;
  selected: boolean;
  onSelect: () => void;
}) {
  const unread = notification.read_at == null;
  // An order that's been taken or cancelled is history — still listed (the
  // driver needs to see it went away) but visually recessed and not actionable.
  const actionable = notification.order_status === 'pending';

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full rounded-xl border px-4 py-3 text-left transition-colors ${
        selected
          ? 'border-[#8C7CFF] bg-[#8C7CFF]/10'
          : actionable
            ? 'border-white/10 bg-black/20 hover:bg-white/5'
            : 'border-white/5 bg-black/20 opacity-55 hover:bg-white/5'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
          #{notification.order_id}
          {unread && actionable && (
            <span className="h-1.5 w-1.5 rounded-full bg-[#8C7CFF]" />
          )}
        </span>
        <OrderStatusPill status={notification.order_status} />
      </div>

      <div className="mb-2 text-[12.5px] leading-snug">
        <span className="block truncate text-[#F5F5F5]" title={notification.pickup_label}>
          {notification.pickup_label}
        </span>
        <span className="text-[#6B6B6B]">→ </span>
        <span className="block truncate text-[#F5F5F5]" title={notification.dropoff_label}>
          {notification.dropoff_label}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#A3A3A3]">
        <span>{formatDateTime(notification.depart_at)}</span>
        <span>{Number(notification.distance_km).toFixed(1)} km</span>
        <span className="font-semibold text-[#34D399]">
          ${Number(notification.total_fare).toFixed(2)}
        </span>
      </div>

      {notification.my_offer_status && (
        <div className="mt-2 border-t border-white/10 pt-2 text-[11.5px]">
          <span
            className={
              notification.my_offer_status === 'accepted'
                ? 'text-[#34D399]'
                : 'text-[#6B6B6B]'
            }
          >
            You{' '}
            {notification.my_offer_status === 'accepted' ? 'offered to drive' : 'declined this'}
          </span>
        </div>
      )}
    </button>
  );
}

/** Top-of-map card: the fare and route stats for the open request. */
function OrderSummaryCard({
  order,
  loading,
  error,
}: {
  order: HireOrder | null;
  loading: boolean;
  error: string | null;
}) {
  if (error) {
    return (
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-red-500/20 bg-black/60 px-5 py-4 backdrop-blur-xl">
        <p className="text-[13px] text-red-400">{error}</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-white/10 bg-black/60 px-5 py-4 backdrop-blur-xl">
        <p className="text-[13px] text-[#6B6B6B]">
          {loading
            ? 'Loading request…'
            : 'Select a ride request to see its route and fare.'}
        </p>
      </div>
    );
  }

  // The fare is read from the ORDER, not recomputed from distance_km. The
  // schema snapshots base/distance/service/total at publish time precisely so
  // the number a driver accepts is the number the customer agreed to, even if
  // the rates in lib/hire/fare.ts are retuned later. Re-deriving it here would
  // make the driver agree to a price nobody quoted them, and could disagree
  // with the stored invoice. calculateFare is still the single source of the
  // RATE, but it is not called on the read path.
  //
  // Stored values are NUMERIC columns, which pg returns as strings, so each is
  // coerced and range-checked: a corrupt row should blank one figure, not render
  // "$NaN" as though it were a real price.
  const fare = readStoredFare(order);

  return (
    <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-white/10 bg-black/60 px-5 py-4 backdrop-blur-xl">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-bold text-[#F5F5F5]">
          Order #{order.order_id}
        </h2>
        <OrderStatusPill status={order.status} />
      </div>

      <div className="mb-3.5 flex flex-col gap-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2">
        <RouteStop label="Pickup" value={order.pickup_label} accent />
        <RouteStop label="Drop-off" value={order.dropoff_label} accent />
      </div>

      <div className="grid grid-cols-3 gap-3 border-t border-white/10 pt-3">
        <Stat label="Distance" value={`${Number(order.distance_km).toFixed(1)} km`} />
        <Stat label="Duration" value={formatMinutes(order.duration_min)} />
        <Stat
          label="You'll earn"
          value={fare ? `$${fare.total_fare.toFixed(2)}` : '—'}
          accentClassName="text-[#34D399]"
        />
      </div>

      {fare && (
        <div className="mt-3 border-t border-white/10 pt-2.5 text-[11.5px] text-[#6B6B6B]">
          ${fare.base_fare.toFixed(2)} base + ${fare.distance_charge.toFixed(2)} distance
          + ${fare.service_fee.toFixed(2)} service
        </div>
      )}

      <div className="mt-2.5 text-[11.5px] text-[#6B6B6B]">
        {order.customer_name} · departs {formatDateTime(order.depart_at)}
      </div>

      {order.notes && (
        <p className="mt-2 rounded-lg border border-white/5 bg-black/30 px-3 py-2 text-[12.5px] leading-relaxed text-[#A3A3A3]">
          {order.notes}
        </p>
      )}
    </div>
  );
}

/** The accept / decline controls. */
function DecisionPanel({
  order,
  driverId,
  canDecide,
  deciding,
  myStatus,
  error,
  message,
  onDecide,
}: {
  order: HireOrder;
  driverId: string;
  canDecide: boolean;
  deciding: boolean;
  myStatus: HireOrder['my_offer_status'];
  error: string | null;
  message: string | null;
  onDecide: (decision: Decision) => void;
}) {
  // Is this order actually ours? Both sides are coerced with Number because pg
  // returns int4 as a number but the column is nullable, and `null == 0` style
  // comparisons on the raw values are how you end up telling a losing driver
  // they got the job.
  const isAssignedToViewer =
    order.assigned_driver_id != null &&
    Number(order.assigned_driver_id) === Number(driverId);

  return (
    <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-white/10 bg-black/60 px-5 py-4 backdrop-blur-xl">
      {error && <p className="mb-2.5 text-[12.5px] text-red-400">{error}</p>}
      {message && <p className="mb-2.5 text-[12.5px] text-[#34D399]">{message}</p>}

      {order.status === 'assigned' ? (
        <div className="space-y-3">
          <p className="text-[13px] leading-relaxed text-[#A3A3A3]">
            {isAssignedToViewer ? (
              <>
                This order has been assigned to you. Check the pickup address and
                head out at {formatDateTime(order.depart_at)}.
              </>
            ) : (
              <>Another driver was assigned to this order. Your offer was closed.</>
            )}
          </p>
          {isAssignedToViewer && (
            <a
              href={`/trips/${order.order_id}`}
              className="inline-flex items-center justify-center rounded-xl bg-[#34D399] px-4 py-2 text-[12.5px] font-medium text-black transition-colors hover:bg-[#34D399]/90"
            >
              Open live trip / Start driving
            </a>
          )}
        </div>
      ) : order.status === 'cancelled' ? (
        <p className="text-[13px] text-[#6B6B6B]">
          The customer cancelled this request.
        </p>
      ) : order.status === 'completed' ? (
        <p className="text-[13px] text-[#6B6B6B]">
          This trip is already complete.
        </p>
      ) : myStatus === 'accepted' ? (
        <>
          <p className="mb-3 text-[13px] leading-relaxed text-[#A3A3A3]">
            You&apos;ve offered to drive this. Several drivers can accept — the
            customer picks one, and you&apos;ll see it here.
          </p>
          <button
            type="button"
            onClick={() => onDecide('rejected')}
            disabled={!canDecide}
            className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2.5 text-[13px] font-semibold text-[#A3A3A3] transition-colors hover:bg-white/10 disabled:opacity-50"
          >
            {deciding ? 'Working…' : 'Withdraw offer'}
          </button>
        </>
      ) : myStatus === 'rejected' ? (
        <>
          <p className="mb-3 text-[13px] leading-relaxed text-[#6B6B6B]">
            You declined this request. Changed your mind? You can still take it —
            the customer hasn&apos;t been given anyone else yet.
          </p>
          <button
            type="button"
            onClick={() => onDecide('accepted')}
            disabled={!canDecide}
            className="w-full rounded-lg bg-[#34D399] px-3 py-2.5 text-[13px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {deciding ? 'Working…' : 'Accept this ride'}
          </button>
        </>
      ) : (
        <>
          <p className="mb-3 text-[13px] leading-relaxed text-[#A3A3A3]">
            Check the route and fare above. Accepting sends the customer your
            offer — it doesn&apos;t take the job, since other drivers can accept too.
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => onDecide('accepted')}
              disabled={!canDecide}
              className="flex-1 rounded-lg bg-[#34D399] px-3 py-2.5 text-[13px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {deciding ? 'Working…' : 'Accept'}
            </button>
            <button
              type="button"
              onClick={() => onDecide('rejected')}
              disabled={!canDecide}
              className="flex-1 rounded-lg border border-white/15 bg-white/5 px-3 py-2.5 text-[13px] font-semibold text-[#A3A3A3] transition-colors hover:bg-white/10 disabled:opacity-50"
            >
              Decline
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * The fare as stored on the order, or null if any part is unreadable.
 *
 * Deliberately NOT calculateFare() — see the call site. Returns null for the
 * whole breakdown rather than per-field so the card can't render a total that
 * doesn't match the parts underneath it, which would be worse than showing
 * nothing.
 */
function readStoredFare(order: HireOrder) {
  const base = Number(order.base_fare);
  const distance = Number(order.distance_charge);
  const service = Number(order.service_fee);
  const total = Number(order.total_fare);

  if (![base, distance, service, total].every((n) => Number.isFinite(n) && n >= 0)) {
    return null;
  }

  return { base_fare: base, distance_charge: distance, service_fee: service, total_fare: total };
}

function OrderStatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: 'bg-[#F5C542]/[0.12] text-[#F5C542]',
    assigned: 'bg-[#34D399]/[0.12] text-[#34D399]',
    completed: 'bg-white/[0.08] text-[#A3A3A3]',
    cancelled: 'bg-[#F87171]/[0.12] text-[#F87171]',
  };

  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold capitalize ${
        styles[status] ?? 'bg-white/[0.08] text-[#A3A3A3]'
      }`}
    >
      {status}
    </span>
  );
}

function RouteStop({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-baseline gap-2">
      <span
        className={`w-16 shrink-0 text-[11px] font-semibold uppercase tracking-wide ${
          accent ? 'text-[#F5C542]' : 'text-[#6B6B6B]'
        }`}
      >
        {label}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#F5F5F5]" title={value}>
        {value}
      </span>
    </div>
  );
}

function Stat({
  label,
  value,
  accentClassName,
}: {
  label: string;
  value: string;
  accentClassName?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1 truncate text-[11px] uppercase tracking-wide text-[#6B6B6B]">
        {label}
      </div>
      <div
        className={`truncate text-[15px] font-bold ${accentClassName ?? 'text-[#F5F5F5]'}`}
      >
        {value}
      </div>
    </div>
  );
}

function formatDateTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatMinutes(mins: number) {
  const hrs = Math.floor(mins / 60);
  const rem = Math.round(mins % 60);
  return hrs > 0 ? `${hrs}h ${rem}m` : `${rem}m`;
}

function MapFallback({ text }: { text: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#0D0D0D]">
      <span className="text-[13px] text-[#6B6B6B]">{text}</span>
    </div>
  );
}
