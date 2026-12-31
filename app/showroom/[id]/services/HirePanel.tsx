'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  assignHireDriver,
  createHireOrder,
  getHireOrderDetail,
  getHireOrders,
} from '@/lib/api/hire';
import { calculateFare } from '@/lib/hire/fare';
import type { HireOffer, HireOrder } from '@/lib/types';
import type { SearchPoint } from './Maps';

/**
 * Hire panel for /showroom/[id]/services — the "Hire a Driver" tab.
 *
 * The customer end of the hire flow, and the mirror image of CarpoolPanel:
 *
 *   carpool  the CAR owner publishes a route; drivers apply; the owner accepts
 *            one applicant, which immediately takes the seat.
 *   hire     the CUSTOMER publishes a ride request; every driver is notified;
 *            drivers accept or decline; the customer then picks one of the
 *            drivers who accepted.
 *
 * That last difference is why this isn't a copy of CarpoolPanel with the words
 * swapped: here accepting is not a terminal state. Several drivers can accept
 * the same order and the order stays open until the customer chooses, so this
 * panel has a third step (choose a driver) that CarpoolPanel doesn't have, and
 * no step 2 that CarpoolPanel has (review applicants to accept).
 *
 * The map and the From/To search fields are the page's, not this panel's —
 * passed in as props for the same reason CarpoolPanel takes them. The fare
 * shown here is computed by lib/hire/fare.ts, the exact module the server uses
 * to price the order, so the quote on screen is the number that gets stored.
 */

export interface HirePanelProps {
  /** The signed-in user, resolved server-side by the page. */
  viewerId: string;
  /** Optional car selected from /showroom?tab=hire&carId=<id>. */
  carId?: number | null;
  /** Origin/destination currently set in the page's own From/To search bars. */
  fromPoint: SearchPoint | null;
  toPoint: SearchPoint | null;
  /**
   * The live route metrics the map calculated for the current From/To pair, or
   * null while it's still fetching. The order is priced off these, so the panel
   * cannot publish until they exist — a fare guessed from a straight line
   * between two markers would not match what the driver is shown.
   */
  routeInfo: { distanceKm: number; durationMin: number } | null;
  routeLoading: boolean;
  /**
   * The Leaflet instance owned by the page's map, so opening one of the
   * customer's orders flies the shared map to it instead of mounting a second
   * map.
   */
  map: import('leaflet').Map | null;
  /**
   * Renders the actual pickup/drop-off pickers inside the form's From / To rows.
   *
   * These used to be inert text showing "Not set", with the only editable fields
   * floating over the map — so the form appeared to have two broken fields while
   * the real inputs sat somewhere else entirely, and the copy told the user to
   * look "above the map". Passing the renderers in (rather than the panel
   * importing SearchBar itself) keeps the map's Leaflet instance in the page
   * that owns the map, which is what SearchBar needs in order to fly to a
   * chosen point.
   *
   * Optional so the services page — which has its own From / To bars in its
   * header, positioned right above the panel — can keep the read-only summary
   * and pass nothing.
   */
  renderPickupField?: () => React.ReactNode;
  renderDropoffField?: () => React.ReactNode;
}

type FormState = {
  departAt: string;
  notes: string;
};

const EMPTY_FORM: FormState = { departAt: '', notes: '' };

export default function HirePanel({
  viewerId,
  carId,
  fromPoint,
  toPoint,
  routeInfo,
  routeLoading,
  map,
  renderPickupField,
  renderDropoffField,
}: HirePanelProps) {
  // null = loading. See CarpoolPanel's note on the same pattern.
  const [orders, setOrders] = useState<HireOrder[] | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  // The open order's driver roster, tagged with the order id so a selection
  // change shows its own loading state.
  const [detail, setDetail] = useState<{
    orderId: number;
    order: HireOrder;
    offers: HireOffer[];
  } | null>(null);
  const [detailError, setDetailError] = useState<{
    orderId: number;
    message: string;
  } | null>(null);

  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishSuccess, setPublishSuccess] = useState<string | null>(null);

  const [assigningId, setAssigningId] = useState<number | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);

  // ── Load this customer's orders ─────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    getHireOrders()
      .then((data) => {
        if (cancelled) return;
        setOrders(data);
        setOrdersError(null);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setOrders([]);
        setOrdersError(err.message || 'Failed to load your ride requests');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // ── Load the selected order's driver roster ─────────────────────────────
  useEffect(() => {
    if (selectedOrderId == null) return;

    let cancelled = false;

    getHireOrderDetail(selectedOrderId)
      .then((data) => {
        if (cancelled) return;
        setDetail({ orderId: selectedOrderId, ...data });
        setDetailError(null);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setDetailError({ orderId: selectedOrderId, message: err.message });
      });

    return () => {
      cancelled = true;
    };
  }, [selectedOrderId]);

  // Re-read after a mutation. A callback rather than an effect so it runs in
  // response to a user action, which is the only time it should.
  const refresh = useCallback(async () => {
    try {
      setOrders(await getHireOrders());
      setOrdersError(null);
    } catch (err) {
      setOrdersError(
        err instanceof Error ? err.message : 'Failed to load your ride requests'
      );
    }

    if (selectedOrderId != null) {
      try {
        setDetail({
          orderId: selectedOrderId,
          ...(await getHireOrderDetail(selectedOrderId)),
        });
        setDetailError(null);
      } catch (err) {
        setDetailError({
          orderId: selectedOrderId,
          message: err instanceof Error ? err.message : 'Failed to load request',
        });
      }
    }
  }, [selectedOrderId]);

  const selectedOrder =
    detail != null && detail.orderId === selectedOrderId ? detail.order : null;
  const offers = detail != null && detail.orderId === selectedOrderId ? detail.offers : [];

  const originLabel = fromPoint?.label?.trim() ?? '';
  const destinationLabel = toPoint?.label?.trim() ?? '';
  const viewerIdNum = Number(viewerId);

  // ── Publish a ride request ──────────────────────────────────────────────
  const handlePublish = async () => {
    setPublishError(null);
    setPublishSuccess(null);

    if (!fromPoint || !originLabel) {
      setPublishError('Pick a pickup point in the "From" search above the map.');
      return;
    }
    if (!toPoint || !destinationLabel) {
      setPublishError('Pick a destination in the "To" search above the map.');
      return;
    }
    if (!form.departAt) {
      setPublishError('Set a departure time.');
      return;
    }
    // The fare is derived from the route the map measured, so without it there
    // is nothing to price the trip with.
    if (!routeInfo) {
      setPublishError(
        routeLoading
          ? 'Still calculating the route…'
          : 'The route could not be calculated — try re-picking the destination.'
      );
      return;
    }

    setPublishing(true);
    try {
      // createHireOrder returns { order, notifiedDrivers } — the count is needed
      // below, so the order is read off the wrapper rather than being the whole
      // return value.
      const { order: created, notifiedDrivers } = await createHireOrder({
        pickup_label: originLabel,
        pickup_latitude: fromPoint.point.lat,
        pickup_longitude: fromPoint.point.lng,
        dropoff_label: destinationLabel,
        dropoff_latitude: toPoint.point.lat,
        dropoff_longitude: toPoint.point.lng,
        // Raw datetime-local string; the API normalises it to an absolute
        // instant server-side, where the timezone offset is known.
        depart_at: form.departAt,
        distance_km: routeInfo.distanceKm,
        duration_min: Math.round(routeInfo.durationMin),
        notes: form.notes,
        car_id: carId ?? null,
      });

      setForm(EMPTY_FORM);
      // Open the request we just made, so the driver roster is visible straight
      // away rather than leaving the panel on "nothing selected yet".
      setSelectedOrderId(created.order_id);

      // The count is branchy because "drivers have been notified" is now a claim
      // that can be false. Since drivers are only notified when the pickup falls
      // inside their service area (see driver_profiles), publishing to an area
      // nobody covers is an ordinary outcome, not an edge case — and telling a
      // customer their request was sent when it wasn't is the worst possible
      // response, because they then stop checking.
      setPublishSuccess(
        notifiedDrivers > 0
          ? `Request #${created.order_id} published — ${notifiedDrivers} ${
              notifiedDrivers === 1 ? 'driver has' : 'drivers have'
            } been notified.`
          : `Request #${created.order_id} published, but no drivers are set up to cover that area yet. You'll be notified here as soon as one is.`
      );

      await refresh();
    } catch (err) {
      setPublishError(
        err instanceof Error ? err.message : 'Failed to publish request'
      );
    } finally {
      setPublishing(false);
    }
  };

  // ── Choose a driver ────────────────────────────────────────────────────
  const handleAssign = async (driverId: number, driverName: string) => {
    if (selectedOrderId == null) return;

    setAssignError(null);
    setAssigningId(driverId);
    try {
      await assignHireDriver(selectedOrderId, driverId);
      // Re-read rather than patching local state: assigning rejects every other
      // accepted offer in the same transaction, so only a fresh read knows the
      // true resulting state.
      await refresh();
    } catch (err) {
      setAssignError(
        err instanceof Error
          ? err.message
          : `Could not assign ${driverName}`
      );
    } finally {
      setAssigningId(null);
    }
  };

  // Fly the shared map to the open order, so the map and the list agree on
  // which request is being reviewed. Reuses the page's Leaflet instance rather
  // than mounting a second map, which would drop the tile cache and flash.
  useEffect(() => {
    if (!map || !selectedOrder) return;

    const pickup: [number, number] = [
      Number(selectedOrder.pickup_latitude),
      Number(selectedOrder.pickup_longitude),
    ];
    const dropoff: [number, number] = [
      Number(selectedOrder.dropoff_latitude),
      Number(selectedOrder.dropoff_longitude),
    ];

    // Same maxZoom guard as the map's own FitBounds: two identical points (bad
    // data) would otherwise zoom to maxZoom on one spot and render as a
    // featureless black tile.
    if (!pickup.every(Number.isFinite) || !dropoff.every(Number.isFinite)) return;

    map.fitBounds([pickup, dropoff], { padding: [72, 72], maxZoom: 15 });
  }, [map, selectedOrder]);

  return (
    <div className="flex flex-col gap-4">
      {/* ── Step 1: set the trip and publish ──────────────────────────── */}
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <StepHeader step={1} title="Set your trip" />
        <p className="mb-3 mt-1 text-[12px] leading-relaxed text-[#6B6B6B]">
          {/* The wording depends on whether this panel owns the pickers. When it
              does, they are the fields directly below and saying "above the map"
              would point the user at the wrong place — which is exactly the
              confusion this layout change exists to remove. The services page
              still keeps its own bars in the header, so it keeps that phrasing. */}
          {renderPickupField
            ? 'Set your pickup and drop-off below. We measure the route and quote the fare — every driver is notified when you publish.'
            : 'Set the pickup and drop-off in the From / To fields above the map. We measure the route and quote the fare — every driver is notified when you publish.'}
        </p>

        {/* The pickers, when this panel hosts them. Previously this block was a
            read-only "Not set" summary, which is why the form looked like it had
            two dead fields while the only usable inputs floated over the map. */}
        {renderPickupField && renderDropoffField ? (
          <div className="mb-3 flex flex-col gap-2">
            <Field label="From">
              <div className="relative">{renderPickupField()}</div>
            </Field>
            <Field label="To">
              <div className="relative">{renderDropoffField()}</div>
            </Field>
          </div>
        ) : (
          <div className="mb-3 flex flex-col gap-1.5 rounded-lg border border-white/10 bg-black/30 px-3 py-2">
            <RouteStop label="From" value={originLabel || 'Not set'} accent={Boolean(originLabel)} />
            <RouteStop
              label="To"
              value={destinationLabel || 'Not set'}
              accent={Boolean(destinationLabel)}
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Field label="Departs">
            <input
              type="datetime-local"
              value={form.departAt}
              onChange={(e) => setForm((f) => ({ ...f, departAt: e.target.value }))}
              className={INPUT_CLASS}
            />
          </Field>
        </div>

        <div className="mt-2.5 flex flex-col gap-1.5">
          <Field label="Notes for the driver (optional)">
            <input
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. two large suitcases, extra stop on the way"
              className={INPUT_CLASS}
            />
          </Field>
        </div>

        <FareQuote routeInfo={routeInfo} routeLoading={routeLoading} />

        {publishError && <p className="mt-2.5 text-[12px] text-red-400">{publishError}</p>}
        {publishSuccess && (
          <p className="mt-2.5 text-[12px] text-[#34D399]">{publishSuccess}</p>
        )}

        <button
          type="button"
          onClick={handlePublish}
          disabled={publishing}
          className="mt-3 w-full rounded-lg bg-[#8C7CFF] px-3 py-2.5 text-[13px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {publishing ? 'Publishing…' : 'Request a driver'}
        </button>
      </section>

      {/* ── Step 2: choose a driver ───────────────────────────────────── */}
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <StepHeader step={2} title="Choose a driver" />

        {orders == null ? (
          <p className="mt-2 text-[12px] text-[#6B6B6B]">Loading your requests…</p>
        ) : ordersError ? (
          <p className="mt-2 text-[12px] text-red-400">{ordersError}</p>
        ) : orders.length === 0 ? (
          <p className="mt-2 text-[12px] leading-relaxed text-[#6B6B6B]">
            You haven&apos;t requested a ride yet. Set a route above and publish
            — drivers will be notified and their offers appear here.
          </p>
        ) : (
          <div className="mt-2.5 flex flex-col gap-2">
            {orders.map((order) => (
              <OrderListItem
                key={order.order_id}
                order={order}
                selected={order.order_id === selectedOrderId}
                onSelect={() => setSelectedOrderId(order.order_id)}
              />
            ))}
          </div>
        )}

        <div className="mt-3 border-t border-white/10 pt-3">
          {selectedOrderId == null ? (
            <p className="text-[12px] text-[#6B6B6B]">
              Select a request above to see who accepted.
            </p>
          ) : detailError?.orderId === selectedOrderId ? (
            <p className="text-[12px] text-red-400">{detailError.message}</p>
          ) : detail?.orderId !== selectedOrderId ? (
            <p className="text-[12px] text-[#6B6B6B]">Loading drivers…</p>
          ) : (
            <OfferList
              order={detail.order}
              offers={offers}
              viewerIdNum={viewerIdNum}
              assigningId={assigningId}
              assignError={assignError}
              onAssign={handleAssign}
            />
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

const INPUT_CLASS =
  'w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-[12.5px] text-[#F5F5F5] outline-none placeholder:text-[#6B6B6B] focus:border-[#8C7CFF] [color-scheme:dark]';

/**
 * The live fare quote.
 *
 * Computed with the same lib/hire/fare module the server prices the order with,
 * so this number and the stored total_fare come from identical arithmetic. The
 * alternative — showing the estimate and letting the server decide — is how a
 * customer ends up quoted one fare on screen and charged another.
 */
function FareQuote({
  routeInfo,
  routeLoading,
}: {
  routeInfo: { distanceKm: number; durationMin: number } | null;
  routeLoading: boolean;
}) {
  if (!routeInfo) {
    return (
      <div className="mt-3 rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-[12.5px] text-[#6B6B6B]">
        {routeLoading ? 'Calculating route…' : 'Set both ends of the trip to see the fare.'}
      </div>
    );
  }

  const fare = calculateFare(routeInfo.distanceKm);

  return (
    <div className="mt-3 rounded-lg border border-[#8C7CFF]/30 bg-[#8C7CFF]/[0.07] px-3 py-2.5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
          Quoted fare
        </span>
        <span className="text-[18px] font-bold text-[#34D399]">
          ${fare.total_fare.toFixed(2)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#A3A3A3]">
        <span>{routeInfo.distanceKm.toFixed(1)} km</span>
        <span>
          {routeInfo.durationMin < 60
            ? `${Math.round(routeInfo.durationMin)} min`
            : `${Math.floor(routeInfo.durationMin / 60)}h ${Math.round(routeInfo.durationMin % 60)}m`}
        </span>
      </div>
      <div className="mt-1.5 text-[11px] text-[#6B6B6B]">
        ${fare.base_fare.toFixed(2)} base + ${fare.distance_charge.toFixed(2)} distance + $
        {fare.service_fee.toFixed(2)} service
      </div>
    </div>
  );
}

function StepHeader({ step, title }: { step: number; title: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#8C7CFF] text-[11px] font-bold text-black">
        {step}
      </span>
      <span className="text-xs font-semibold uppercase tracking-wide text-[#A3A3A3]">
        {title}
      </span>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
        {label}
      </span>
      {children}
    </div>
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
        className={`w-9 shrink-0 text-[11px] font-semibold uppercase tracking-wide ${
          accent ? 'text-[#F5C542]' : 'text-[#6B6B6B]'
        }`}
      >
        {label}
      </span>
      <span
        className={`min-w-0 truncate text-[12.5px] ${
          value === 'Not set' ? 'text-[#6B6B6B]' : 'text-[#F5F5F5]'
        }`}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}

function OrderListItem({
  order,
  selected,
  onSelect,
}: {
  order: HireOrder;
  selected: boolean;
  onSelect: () => void;
}) {
  const offerCount = Number(order.offer_count ?? 0);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
        selected
          ? 'border-[#8C7CFF] bg-[#8C7CFF]/10'
          : 'border-white/10 bg-black/20 hover:bg-white/5'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
          Request #{order.order_id}
        </span>
        <OrderStatus status={order.status} />
      </div>

      <div className="mb-1.5 text-[12.5px] leading-snug">
        <span className="block truncate text-[#F5F5F5]" title={order.pickup_label}>
          {order.pickup_label}
        </span>
        <span className="text-[#6B6B6B]">→</span>{' '}
        <span className="block truncate text-[#F5F5F5]" title={order.dropoff_label}>
          {order.dropoff_label}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#A3A3A3]">
        <span>{formatDateTime(order.depart_at)}</span>
        <span>{Number(order.distance_km).toFixed(1)} km</span>
        <span className="font-semibold text-[#34D399]">
          ${Number(order.total_fare).toFixed(2)}
        </span>
      </div>

      {order.status === 'pending' && offerCount > 0 && (
        <div className="mt-2 border-t border-white/10 pt-2 text-[11.5px] font-semibold text-[#F5C542]">
          {offerCount} driver{offerCount === 1 ? '' : 's'} accepted — pick one
        </div>
      )}
      {order.assigned_driver_name && (
        <div className="mt-2 border-t border-white/10 pt-2 text-[11.5px] text-[#34D399]">
          Driver: {order.assigned_driver_name}
        </div>
      )}
    </button>
  );
}

function OfferList({
  order,
  offers,
  viewerIdNum,
  assigningId,
  assignError,
  onAssign,
}: {
  order: HireOrder;
  offers: HireOffer[];
  viewerIdNum: number;
  assigningId: number | null;
  assignError: string | null;
  onAssign: (driverId: number, driverName: string) => void;
}) {
  const accepted = offers.filter((o) => o.status === 'accepted');

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
          Drivers
        </span>
        <span className="text-[11.5px] text-[#A3A3A3]">
          {accepted.length} accepted
        </span>
      </div>

      {/* ── Step 3: pick one ──────────────────────────────────────────── */}
      {order.status === 'assigned' ? (
        <div className="rounded-lg border border-[#34D399]/30 bg-[#34D399]/[0.07] px-3 py-2.5 text-[12.5px] text-[#34D399]">
          {order.assigned_driver_name
            ? `${order.assigned_driver_name} is driving this trip. Every other offer was declined.`
            : 'A driver has been assigned to this trip.'}
        </div>
      ) : order.status !== 'pending' ? (
        <p className="text-[12px] text-[#6B6B6B]">
          This request is {order.status} and is no longer taking offers.
        </p>
      ) : (
        <div className="rounded-lg border border-[#8C7CFF]/30 bg-[#8C7CFF]/[0.07] px-3 py-2.5">
          <p className="text-[12.5px] leading-relaxed text-[#A3A3A3]">
            {accepted.length === 0
              ? 'No drivers have accepted yet. They were all notified when you published — offers appear here as they come in.'
              : `${accepted.length} driver${accepted.length === 1 ? '' : 's'} accepted. Pick one below; the others are declined automatically.`}
          </p>
        </div>
      )}

      {assignError && <p className="text-[12px] text-red-400">{assignError}</p>}

      {offers.length === 0 ? (
        <p className="text-[12px] text-[#6B6B6B]">No drivers have responded yet.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {offers.map((offer) => (
            <OfferCard
              key={offer.offer_id}
              offer={offer}
              // Only an accepted driver can be assigned, and only while the
              // order is still open — the API enforces both, this just keeps the
              // UI from offering an action that would 409.
              showAssign={
                order.status === 'pending' && offer.status === 'accepted'
              }
              isAssigned={
                order.assigned_driver_id != null &&
                Number(order.assigned_driver_id) === offer.driver_id
              }
              // Defensive: a customer can't be in their own driver list, but if
              // they ever were, showing them a "choose yourself" button would be
              // nonsense.
              isSelf={Number(offer.driver_id) === viewerIdNum}
              busy={assigningId === offer.driver_id}
              onAssign={onAssign}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function OfferCard({
  offer,
  showAssign,
  isAssigned,
  isSelf,
  busy,
  onAssign,
}: {
  offer: HireOffer;
  showAssign: boolean;
  isAssigned: boolean;
  isSelf: boolean;
  busy: boolean;
  onAssign: (driverId: number, driverName: string) => void;
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-2.5 ${
        isAssigned
          ? 'border-[#34D399]/40 bg-[#34D399]/[0.07]'
          : offer.status === 'accepted'
            ? 'border-white/10 bg-black/20'
            : 'border-white/5 bg-black/20 opacity-60'
      }`}
    >
      <div className="mb-1 flex items-start justify-between gap-2">
        <span className="text-[13px] font-semibold text-[#F5F5F5]">
          {offer.driver_name}
        </span>
        <StatusText status={offer.status} />
      </div>

      <div className="mb-1.5 text-[11.5px] text-[#A3A3A3]">
        responded {formatDateTime(offer.created_at)}
      </div>

      {/* Contact details are exposed to the customer only — the API refuses this
          list to anyone but the order's owner. */}
      <div className="mb-1.5 flex flex-col gap-0.5 text-[11.5px] text-[#6B6B6B]">
        <span className="truncate">{offer.driver_email}</span>
        {offer.driver_phone && <span className="truncate">{offer.driver_phone}</span>}
      </div>

      {showAssign && !isSelf && (
        <button
          type="button"
          onClick={() => onAssign(offer.driver_id, offer.driver_name)}
          disabled={busy}
          className="mt-2 w-full rounded-lg bg-[#34D399] px-3 py-2 text-[12.5px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy ? 'Assigning…' : `Choose ${offer.driver_name}`}
        </button>
      )}

      {isAssigned && (
        <p className="mt-2 text-[11.5px] font-semibold text-[#34D399]">
          Assigned to this trip
        </p>
      )}
    </div>
  );
}

function OrderStatus({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: 'bg-[#F5C542]/[0.12] text-[#F5C542]',
    assigned: 'bg-[#34D399]/[0.12] text-[#34D399]',
    completed: 'bg-white/[0.08] text-[#A3A3A3]',
    cancelled: 'bg-[#F87171]/[0.12] text-[#F87171]',
  };

  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold capitalize ${
        styles[status] ?? 'bg-white/[0.08] text-[#A3A3A3]'
      }`}
    >
      {status}
    </span>
  );
}

function StatusText({ status }: { status: string }) {
  const styles: Record<string, string> = {
    accepted: 'text-[#34D399]',
    rejected: 'text-[#F87171]',
    withdrawn: 'text-[#6B6B6B]',
  };

  return (
    <span
      className={`shrink-0 text-[11px] font-bold uppercase tracking-wide ${
        styles[status] ?? 'text-[#A3A3A3]'
      }`}
    >
      {status}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
