'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  applyToCarpoolRoute,
  createCarpoolRoute,
  decideCarpoolApplication,
  getCarpoolRouteDetail,
  getCarpoolRoutes,
} from '@/lib/api/carpool';
import type {
  CarpoolApplication,
  CarpoolRoute,
  CreateCarpoolRouteData,
} from '@/lib/types';
import type { SearchPoint } from './Maps';

/**
 * Carpooling panel for /showroom/[id]/services.
 *
 * The flow this implements, end to end:
 *
 *   1. SELECT A ROUTE — the owner searches an origin and a destination in the
 *      two MapSearchBar fields, sets a departure time, seat count and price,
 *      and publishes. Both points are real geocoded coordinates, and they're
 *      pushed up to the map so the route draws before it's ever saved.
 *   2. DRIVERS REVIEW — each open route lists how many applications are
 *      waiting. Opening one as the owner reveals the applicant list (names,
 *      contact details, requested seats, their message, when they applied).
 *   3. ACCEPT A DRIVER — accepting one applicant atomically rejects every
 *      other pending applicant and consumes their seats. The server enforces
 *      the one-driver-per-route rule; this component just reflects the result.
 *
 * `viewerId` is the signed-in user, passed down by the server component (same
 * pattern as customerId/carId in service.tsx — requireUser() is server-only).
 * It's used to hide the owner-only controls rather than to authorise anything:
 * every permission check is repeated server-side.
 */

export interface CarpoolPanelProps {
  carId: string;
  carLabel: string;
  viewerId: string;
  /** Origin/destination currently set in the page's own From/To search bars. */
  fromPoint: SearchPoint | null;
  toPoint: SearchPoint | null;
  /**
   * The Leaflet instance owned by the page's map, so selecting a route can
   * fly the shared map to it instead of this panel mounting a second map.
   */
  map: import('leaflet').Map | null;
}

type FormState = {
  departAt: string;
  seatsTotal: string;
  pricePerSeat: string;
  notes: string;
};

const EMPTY_FORM: FormState = {
  departAt: '',
  seatsTotal: '3',
  pricePerSeat: '0',
  notes: '',
};

export default function CarpoolPanel({
  carId,
  carLabel,
  viewerId,
  fromPoint,
  toPoint,
  map,
}: CarpoolPanelProps) {
  const viewerIdNum = Number(viewerId);

  // Routes are held as `null` while loading rather than in a separate boolean.
  // An effect that flips a loading flag synchronously on entry is the
  // set-state-in-effect antipattern (a cascading render for a value the render
  // can derive itself), so loading is expressed as "we have no data yet".
  const [routes, setRoutes] = useState<CarpoolRoute[] | null>(null);
  const [routesError, setRoutesError] = useState<string | null>(null);

  // Applicant data is tagged with the route it belongs to. A selection change
  // therefore shows "loading" on its own (tag mismatch) without the effect
  // needing to reset anything synchronously.
  const [detail, setDetail] = useState<{
    routeId: number;
    route: CarpoolRoute;
    applications: CarpoolApplication[];
  } | null>(null);
  const [detailError, setDetailError] = useState<{
    routeId: number;
    message: string;
  } | null>(null);

  // Which route's applicants are on screen. The list and the map both follow
  // this, so they can never disagree about which route is being reviewed.
  const [selectedRouteId, setSelectedRouteId] = useState<number | null>(null);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applyMessage, setApplyMessage] = useState('');

  // Which application is mid-decision, so only that row shows a spinner and a
  // double-click on Accept can't fire two PATCHes.
  const [decidingId, setDecidingId] = useState<number | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  // ── Load this car's routes ──────────────────────────────────────────────
  // Every state write below happens in a promise callback, never synchronously
  // in the effect body — see the note on the `routes` state above.
  useEffect(() => {
    let cancelled = false;

    getCarpoolRoutes(Number(carId))
      .then((data) => {
        if (cancelled) return;
        setRoutes(data);
        setRoutesError(null);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setRoutes([]);
        setRoutesError(err.message || 'Failed to load carpool routes');
      });

    return () => {
      cancelled = true;
    };
  }, [carId]);

  // ── Load the selected route's applicant list ────────────────────────────
  useEffect(() => {
    if (selectedRouteId == null) return;

    let cancelled = false;

    getCarpoolRouteDetail(selectedRouteId)
      .then((data) => {
        if (cancelled) return;
        setDetail({ routeId: selectedRouteId, ...data });
        setDetailError(null);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setDetailError({ routeId: selectedRouteId, message: err.message });
      });

    return () => {
      cancelled = true;
    };
  }, [selectedRouteId]);

  // Re-read both lists after a mutation. Kept as a callback (not an effect) so
  // it runs in response to a user action, which is the only time it should.
  const refresh = useCallback(async () => {
    try {
      setRoutes(await getCarpoolRoutes(Number(carId)));
      setRoutesError(null);
    } catch (err) {
      setRoutesError(
        err instanceof Error ? err.message : 'Failed to load carpool routes'
      );
    }

    if (selectedRouteId != null) {
      try {
        setDetail({
          routeId: selectedRouteId,
          ...(await getCarpoolRouteDetail(selectedRouteId)),
        });
        setDetailError(null);
      } catch (err) {
        setDetailError({
          routeId: selectedRouteId,
          message: err instanceof Error ? err.message : 'Failed to load route',
        });
      }
    }
  }, [carId, selectedRouteId]);

  // ── Draw the route currently being composed on the shared map ───────────
  // Nothing to do here: the map already renders from `fromPoint`/`toPoint`,
  // which this panel reads straight from the page's own state. Adding a second
  // source of truth for those two points would let the map and the publish
  // button disagree about what route is being created — which is precisely the
  // bug this avoids by sharing the state instead of copying it.

  const selectedRoute =
    detail != null && detail.routeId === selectedRouteId ? detail.route : null;

  // Is the viewer the owner of the selected route? Drives which controls show.
  const isRouteOwner =
    selectedRoute != null && Number(selectedRoute.owner_id) === viewerIdNum;

  const viewerApplication = useMemo(
    () =>
      (detail != null && detail.routeId === selectedRouteId
        ? detail.applications
        : []
      ).find((a) => Number(a.driver_id) === viewerIdNum) ?? null,
    [detail, selectedRouteId, viewerIdNum]
  );

  const originLabel = fromPoint?.label?.trim() ?? '';
  const destinationLabel = toPoint?.label?.trim() ?? '';

  // ── Publish a route ─────────────────────────────────────────────────────
  const handleCreate = async () => {
    setCreateError(null);
    setCreateSuccess(null);

    const carIdNum = Number(carId);
    if (!Number.isInteger(carIdNum) || carIdNum <= 0) {
      setCreateError('This page must be opened from a valid car.');
      return;
    }

    if (!fromPoint || !originLabel) {
      setCreateError('Pick an origin in the "From" search above the map.');
      return;
    }
    if (!toPoint || !destinationLabel) {
      setCreateError('Pick a destination in the "To" search above the map.');
      return;
    }
    if (!form.departAt) {
      setCreateError('Set a departure time.');
      return;
    }

    const seatsTotal = Number(form.seatsTotal);
    if (!Number.isInteger(seatsTotal) || seatsTotal < 1 || seatsTotal > 8) {
      setCreateError('Seats must be a whole number between 1 and 8.');
      return;
    }

    const pricePerSeat = Number(form.pricePerSeat || '0');
    if (!Number.isFinite(pricePerSeat) || pricePerSeat < 0) {
      setCreateError('Price per seat must be zero or more.');
      return;
    }

    const payload: CreateCarpoolRouteData = {
      car_id: carIdNum,
      origin_label: originLabel,
      origin_latitude: fromPoint.point.lat,
      origin_longitude: fromPoint.point.lng,
      destination_label: destinationLabel,
      destination_latitude: toPoint.point.lat,
      destination_longitude: toPoint.point.lng,
      // Sent as the raw datetime-local string; the API normalises it to an
      // absolute instant server-side, where the timezone offset is known.
      depart_at: form.departAt,
      seats_total: seatsTotal,
      price_per_seat: pricePerSeat,
      notes: form.notes,
    };

    setCreating(true);
    try {
      const created = await createCarpoolRoute(payload);
      setCreateSuccess(`Route #${created.route_id} published.`);
      setForm(EMPTY_FORM);
      // Select the route we just made, so its applicant list opens immediately
      // rather than leaving the panel on "select a route".
      setSelectedRouteId(created.route_id);
      await refresh();
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Failed to publish route'
      );
    } finally {
      setCreating(false);
    }
  };

  // ── Apply as a driver ───────────────────────────────────────────────────
  const handleApply = async () => {
    if (selectedRouteId == null) return;
    setApplyError(null);
    setApplying(true);
    try {
      await applyToCarpoolRoute(
        selectedRouteId,
        1,
        applyMessage.trim() || undefined
      );
      setApplyMessage('');
      await refresh();
    } catch (err) {
      setApplyError(
        err instanceof Error ? err.message : 'Failed to apply for this route'
      );
    } finally {
      setApplying(false);
    }
  };

  // ── Accept / reject ─────────────────────────────────────────────────────
  const handleDecision = async (
    applicationId: number,
    decision: 'accepted' | 'rejected'
  ) => {
    setDecisionError(null);
    setDecidingId(applicationId);
    try {
      await decideCarpoolApplication(applicationId, decision);
      // Re-read rather than patching local state by hand: accepting one driver
      // also flips every other pending applicant to rejected and updates the
      // route's seat count and status server-side, so only a fresh read knows
      // the true resulting state.
      await refresh();
    } catch (err) {
      setDecisionError(
        err instanceof Error ? err.message : 'Failed to update application'
      );
    } finally {
      setDecidingId(null);
    }
  };

  // Fly the map to whichever route is selected, so the map and the list stay
  // in sync. Uses the existing Leaflet instance rather than remounting the
  // map, which would drop its tile cache and flash. Bounds are passed as a
  // plain nested array — Leaflet accepts that shape directly, so there's no
  // need to import Leaflet here just to build a LatLngBounds.
  useEffect(() => {
    if (!map || !selectedRoute) return;

    const origin: [number, number] = [
      Number(selectedRoute.origin_latitude),
      Number(selectedRoute.origin_longitude),
    ];
    const destination: [number, number] = [
      Number(selectedRoute.destination_latitude),
      Number(selectedRoute.destination_longitude),
    ];

    // Same maxZoom guard as FitBounds in Maps.tsx: a route whose two points are
    // identical (bad data) would otherwise zoom to maxZoom on one spot and
    // render as a featureless black tile.
    if (!origin.every(Number.isFinite) || !destination.every(Number.isFinite)) {
      return;
    }

    map.fitBounds([origin, destination], { padding: [72, 72], maxZoom: 15 });
  }, [map, selectedRoute]);

  return (
    <div className="flex flex-col gap-4">
      {/* ── Step 1: select a route ─────────────────────────────────────── */}
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <StepHeader step={1} title="Select a route" />
        <p className="mb-3 mt-1 text-[12px] leading-relaxed text-[#6B6B6B]">
          Set the pickup and drop-off in the <span className="text-[#A3A3A3]">From</span> /{' '}
          <span className="text-[#A3A3A3]">To</span> fields above the map — the route
          draws on the map as you search.
        </p>

        <div className="mb-3 flex flex-col gap-1.5 rounded-lg border border-white/10 bg-black/30 px-3 py-2">
          <RouteStop label="From" value={originLabel || 'Not set'} accent />
          <RouteStop
            label="To"
            value={destinationLabel || 'Not set'}
            accent={Boolean(destinationLabel)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Departs">
            <input
              type="datetime-local"
              value={form.departAt}
              onChange={(e) => setForm((f) => ({ ...f, departAt: e.target.value }))}
              className={INPUT_CLASS}
            />
          </Field>
          <Field label="Seats">
            <input
              value={form.seatsTotal}
              onChange={(e) => setForm((f) => ({ ...f, seatsTotal: e.target.value }))}
              inputMode="numeric"
              className={INPUT_CLASS}
            />
          </Field>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <Field label="Price per seat">
            <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 focus-within:border-[#8C7CFF]">
              <span className="text-[12.5px] text-[#6B6B6B]">$</span>
              <input
                value={form.pricePerSeat}
                onChange={(e) =>
                  setForm((f) => ({ ...f, pricePerSeat: e.target.value }))
                }
                inputMode="decimal"
                placeholder="0.00"
                className="min-w-0 flex-1 bg-transparent text-[12.5px] text-[#F5F5F5] outline-none placeholder:text-[#6B6B6B]"
              />
            </div>
          </Field>
          <Field label="Notes (optional)">
            <input
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. luggage space in boot"
              className={INPUT_CLASS}
            />
          </Field>
        </div>

        {createError && <p className="mt-2.5 text-[12px] text-red-400">{createError}</p>}
        {createSuccess && (
          <p className="mt-2.5 text-[12px] text-[#34D399]">{createSuccess}</p>
        )}

        <button
          type="button"
          onClick={handleCreate}
          disabled={creating}
          className="mt-3 w-full rounded-lg bg-[#8C7CFF] px-3 py-2.5 text-[13px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {creating ? 'Publishing…' : `Publish route for ${carLabel}`}
        </button>
      </section>

      {/* ── Step 2: review drivers ─────────────────────────────────────── */}
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <StepHeader step={2} title="Review drivers" />

        {routes == null ? (
          <p className="mt-2 text-[12px] text-[#6B6B6B]">Loading routes…</p>
        ) : routesError ? (
          <p className="mt-2 text-[12px] text-red-400">{routesError}</p>
        ) : routes.length === 0 ? (
          <p className="mt-2 text-[12px] leading-relaxed text-[#6B6B6B]">
            No carpool routes for this car yet. Publish one above and drivers can
            apply to it.
          </p>
        ) : (
          <div className="mt-2.5 flex flex-col gap-2">
            {routes.map((route) => (
              <RouteListItem
                key={route.route_id}
                route={route}
                selected={route.route_id === selectedRouteId}
                onSelect={() => setSelectedRouteId(route.route_id)}
              />
            ))}
          </div>
        )}

        {/* Applicant list for the selected route */}
        <div className="mt-3 border-t border-white/10 pt-3">
          {selectedRouteId == null ? (
            <p className="text-[12px] text-[#6B6B6B]">
              Select a route above to see who has applied.
            </p>
          ) : detailError?.routeId === selectedRouteId ? (
            <p className="text-[12px] text-red-400">{detailError.message}</p>
          ) : detail?.routeId !== selectedRouteId ? (
            <p className="text-[12px] text-[#6B6B6B]">Loading applicants…</p>
          ) : (
            <ApplicantList
              route={detail.route}
              applications={detail.applications}
              isOwner={isRouteOwner}
              viewerApplication={viewerApplication}
              decidingId={decidingId}
              decisionError={decisionError}
              onDecide={handleDecision}
              applying={applying}
              applyError={applyError}
              applyMessage={applyMessage}
              onApplyMessageChange={setApplyMessage}
              onApply={handleApply}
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

function RouteListItem({
  route,
  selected,
  onSelect,
}: {
  route: CarpoolRoute;
  selected: boolean;
  onSelect: () => void;
}) {
  const seatsLeft = route.seats_total - route.seats_taken;
  const pending = route.pending_applications ?? 0;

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
          Route #{route.route_id}
        </span>
        <RouteStatus status={route.status} />
      </div>

      <div className="mb-1.5 text-[12.5px] leading-snug text-[#F5F5F5]">
        <span className="block truncate" title={route.origin_label}>
          {route.origin_label}
        </span>
        <span className="text-[#6B6B6B]">→</span>{' '}
        <span className="block truncate" title={route.destination_label}>
          {route.destination_label}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#A3A3A3]">
        <span>{formatDateTime(route.depart_at)}</span>
        <span>
          {route.seats_taken}/{route.seats_total} seats
          {seatsLeft > 0 ? ` · ${seatsLeft} left` : ' · full'}
        </span>
        {Number(route.price_per_seat) > 0 && (
          <span>${route.price_per_seat}/seat</span>
        )}
      </div>

      {pending > 0 && (
        <div className="mt-2 border-t border-white/10 pt-2 text-[11.5px] font-semibold text-[#F5C542]">
          {pending} driver{pending === 1 ? '' : 's'} awaiting review
        </div>
      )}
      {route.accepted_driver_name && (
        <div className="mt-2 border-t border-white/10 pt-2 text-[11.5px] text-[#34D399]">
          Accepted: {route.accepted_driver_name}
        </div>
      )}
    </button>
  );
}

function RouteStatus({ status }: { status: string }) {
  const styles: Record<string, string> = {
    open: 'bg-[#34D399]/[0.12] text-[#34D399]',
    closed: 'bg-white/[0.08] text-[#A3A3A3]',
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

interface ApplicantListProps {
  route: CarpoolRoute;
  applications: CarpoolApplication[];
  isOwner: boolean;
  viewerApplication: CarpoolApplication | null;
  decidingId: number | null;
  decisionError: string | null;
  onDecide: (applicationId: number, decision: 'accepted' | 'rejected') => void;
  applying: boolean;
  applyError: string | null;
  applyMessage: string;
  onApplyMessageChange: (v: string) => void;
  onApply: () => void;
}

function ApplicantList({
  route,
  applications,
  isOwner,
  viewerApplication,
  decidingId,
  decisionError,
  onDecide,
  applying,
  applyError,
  applyMessage,
  onApplyMessageChange,
  onApply,
}: ApplicantListProps) {
  const accepted = applications.find((a) => a.status === 'accepted') ?? null;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
          Applicants
        </span>
        <span className="text-[11.5px] text-[#A3A3A3]">
          {applications.length} total
        </span>
      </div>

      {/* ── Step 3: accept a driver ────────────────────────────────────── */}
      {isOwner && (
        <div className="rounded-lg border border-[#8C7CFF]/30 bg-[#8C7CFF]/[0.07] px-3 py-2.5">
          {accepted ? (
            <p className="text-[12.5px] text-[#34D399]">
              Driver accepted: <span className="font-semibold">{accepted.driver_name}</span>
              {accepted.seats > 1 ? ` (${accepted.seats} seats)` : ''}. All other
              applicants were declined.
            </p>
          ) : applications.length === 0 ? (
            <p className="text-[12.5px] leading-relaxed text-[#A3A3A3]">
              No drivers have applied yet. Once someone applies, review them below
              and accept one — accepting automatically declines the rest.
            </p>
          ) : (
            <p className="text-[12.5px] leading-relaxed text-[#A3A3A3]">
              Review the applicants below and accept one. Accepting a driver
              reserves {route.seats_total - route.seats_taken} remaining seat
              {route.seats_total - route.seats_taken === 1 ? '' : 's'} and
              declines everyone else.
            </p>
          )}
        </div>
      )}

      {decisionError && <p className="text-[12px] text-red-400">{decisionError}</p>}

      {/* Owner's applicant list, with accept/reject controls */}
      {applications.length === 0 ? (
        <p className="text-[12px] text-[#6B6B6B]">No applications yet.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {applications.map((application) => (
            <ApplicationCard
              key={application.application_id}
              application={application}
              showControls={isOwner}
              busy={decidingId === application.application_id}
              onDecide={onDecide}
            />
          ))}
        </div>
      )}

      {/* Driver view: apply to ride */}
      {!isOwner && (
        <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2.5">
          {viewerApplication && viewerApplication.status !== 'withdrawn' ? (
            <p className="text-[12.5px] text-[#A3A3A3]">
              You applied to this route
              {viewerApplication.seats > 1 ? ` for ${viewerApplication.seats} seats` : ''}.{' '}
              <StatusText status={viewerApplication.status} />
            </p>
          ) : route.status !== 'open' ? (
            <p className="text-[12.5px] text-[#6B6B6B]">
              This route is no longer accepting applications.
            </p>
          ) : (
            <>
              <input
                value={applyMessage}
                onChange={(e) => onApplyMessageChange(e.target.value)}
                placeholder="Add a note for the owner (optional)"
                className={INPUT_CLASS}
              />
              {applyError && (
                <p className="mt-2 text-[12px] text-red-400">{applyError}</p>
              )}
              <button
                type="button"
                onClick={onApply}
                disabled={applying}
                className="mt-2 w-full rounded-lg bg-[#8C7CFF] px-3 py-2 text-[12.5px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {applying ? 'Applying…' : 'Apply to ride'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ApplicationCard({
  application,
  showControls,
  busy,
  onDecide,
}: {
  application: CarpoolApplication;
  showControls: boolean;
  busy: boolean;
  onDecide: (applicationId: number, decision: 'accepted' | 'rejected') => void;
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-2.5 ${
        application.status === 'accepted'
          ? 'border-[#34D399]/40 bg-[#34D399]/[0.07]'
          : application.status === 'pending'
            ? 'border-white/10 bg-black/20'
            : 'border-white/5 bg-black/20 opacity-60'
      }`}
    >
      <div className="mb-1 flex items-start justify-between gap-2">
        <span className="text-[13px] font-semibold text-[#F5F5F5]">
          {application.driver_name}
        </span>
        <StatusText status={application.status} />
      </div>

      <div className="mb-1.5 text-[11.5px] text-[#A3A3A3]">
        {application.seats} seat{application.seats === 1 ? '' : 's'} · applied{' '}
        {formatDateTime(application.created_at)}
      </div>

      {showControls && (
        <div className="mb-1.5 flex flex-col gap-0.5 text-[11.5px] text-[#6B6B6B]">
          <span className="truncate">{application.driver_email}</span>
          {application.driver_phone && (
            <span className="truncate">{application.driver_phone}</span>
          )}
        </div>
      )}

      {application.message && (
        <p className="mb-1.5 rounded-md border border-white/5 bg-black/30 px-2.5 py-1.5 text-[12px] leading-relaxed text-[#A3A3A3]">
          {application.message}
        </p>
      )}

      {showControls && application.status === 'pending' && (
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => onDecide(application.application_id, 'accepted')}
            disabled={busy}
            className="flex-1 rounded-lg bg-[#34D399] px-3 py-2 text-[12.5px] font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? 'Working…' : 'Accept'}
          </button>
          <button
            type="button"
            onClick={() => onDecide(application.application_id, 'rejected')}
            disabled={busy}
            className="flex-1 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[12.5px] font-semibold text-[#A3A3A3] transition-colors hover:bg-white/10 disabled:opacity-50"
          >
            Decline
          </button>
        </div>
      )}
    </div>
  );
}

function StatusText({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: 'text-[#F5C542]',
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

