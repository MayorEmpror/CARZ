'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import type { Map as LeafletMap } from 'leaflet';
import type { RouteInfo, SearchPoint } from '../[id]/services/Maps';
import HirePanel from '../[id]/services/HirePanel';
import { formatWholeNumber, getDailyRate } from '@/lib/format';
import { SkeletonImage } from '@/components/SkeletonImage';

/**
 * ─────────────────────────────────────────────────────────────────────────
 * HIRE A DRIVER  (/showroom?tab=hire)
 * ─────────────────────────────────────────────────────────────────────────
 * The standalone entry point to the hire flow, and the reason the sidebar's
 * "Hire Driver" tab used to lead to a blank page.
 *
 * Why this page had to exist: the Hire tab lives inside a specific car's
 * services page, so the only route to it was /showroom/<id>/services?tab=hire —
 * which requires already knowing a car id. The sidebar advertised "Hire Driver",
 * but /showroom's renderer had no branch for that tab and rendered nothing, so
 * clicking it produced an empty screen. Requiring someone to pick a car before
 * they can hire a driver is also the wrong order conceptually: hiring a ride has
 * nothing to do with the car you happen to be browsing.
 *
 * So this composes the same three pieces the services page uses — the shared
 * Leaflet map, its SearchBar, and HirePanel — without any of the rental or
 * carpool code. HirePanel takes no car id (it only needs the map, the two
 * search points, and the route metrics), which is what makes it reusable here;
 * it was already written car-agnostic, it just had no car-free caller until now.
 *
 * Deliberately reusing the showroom's map rather than mounting a second
 * implementation: TripMap carries the tile-filter hack, the OSRM fetch, the
 * FitBounds/maxZoom guard and the mount-invalidation workaround. A second copy
 * would be a second set of those bugs.
 * ─────────────────────────────────────────────────────────────────────────
 */

// Leaflet touches `window`, so both the map and its SearchBar are browser-only.
const TripMap = dynamic(() => import('../[id]/services/Maps'), {
  ssr: false,
  loading: () => <Fallback text="Loading map…" />,
});

// dynamic() erases the wrapped component's props, so the inferred type is just
// `ComponentType<{}>` and every prop below is a type error. Spelled out
// explicitly — SearchBarProps is not exported from Maps.tsx, so the shape is
// restated here and kept in step with it. `map` is the shared Leaflet instance
// (null until onMapReady fires, which the SearchBar tolerates: it only uses it
// to fly to a chosen point).
type SearchBarComponent = React.ComponentType<{
  map: LeafletMap | null;
  onSelect: (point: { lat: number; lng: number }, label: string) => void;
  placeholder?: string;
  value?: string;
  onClear?: () => void;
}>;

const MapSearchBar = dynamic(
  () => import('../[id]/services/Maps').then((mod) => mod.SearchBar),
  { ssr: false }
) as SearchBarComponent;

export interface SelectedHireCar {
  car_id: number;
  make: string;
  model: string;
  price: number;
  image_url: string | null;
}

export default function HireDriverPage({
  viewerId,
  selectedCar,
}: {
  viewerId: string;
  selectedCar?: SelectedHireCar | null;
}) {
  const [map, setMap] = useState<LeafletMap | null>(null);
  const [fromPoint, setFromPoint] = useState<SearchPoint | null>(null);
  const [toPoint, setToPoint] = useState<SearchPoint | null>(null);
  const [routeInfo, setRouteInfo] = useState<RouteInfo | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  // Clearing the pickup also clears the route, because the route is computed
  // FROM the two points. Leaving a stale routeInfo behind would let the customer
  // publish a trip priced for the previous origin — the fare would be for a
  // journey they are no longer requesting.
  // The SearchBar's onSelect hands back a bare LatLng plus a label, while the hire
// flow works in SearchPoint ({ point, label }) — the same shape the showroom's
// own page builds. Adapted here rather than by changing SearchBar, which is
// shared with the rental and carpool flows and already has three callers relying
// on this signature.
const handlePickup = useCallback((point: { lat: number; lng: number }, label: string) => {
  setFromPoint({ point, label });
  setRouteInfo(null);
}, []);

const handleDropoff = useCallback((point: { lat: number; lng: number }, label: string) => {
  setToPoint({ point, label });
}, []);

// Clearing a field sets the point to NaN rather than null. SearchBar's own
// onClear gives no argument, and the map filters non-finite coordinates before
// handing them to Leaflet (a NaN there crashes its internals), so this is the
// established convention in this codebase for "cleared but still present".
const clearPickup = useCallback(() => {
  setFromPoint({ point: { lat: NaN, lng: NaN }, label: '' });
  setRouteInfo(null);
}, []);

const clearDropoff = useCallback(() => {
  setToPoint({ point: { lat: NaN, lng: NaN }, label: '' });
}, []);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-black lg:flex-row">
      {/* ── Map + search ── */}
      <div className="relative min-h-[45vh] flex-1 bg-black lg:min-h-0">
        <div className="absolute inset-0 z-0">
          <TripMap
            route={null}
            fuelStops={[]}
            fromPoint={fromPoint}
            toPoint={toPoint}
            onRouteInfo={setRouteInfo}
            onRouteLoadingChange={setRouteLoading}
            onMapReady={setMap}
          />
        </div>
      </div>

      {/* ── Form, which now owns the pickup/drop-off pickers ──
          The search fields deliberately live INSIDE the form (passed down to
          HirePanel as renderPickupField/renderDropoffField) rather than
          floating over the map.

          They used to be pinned to the top of the map while the form below
          showed an inert "Not set" summary and told the user to set them
          "above the map" — which, given the form sat BELOW the map, pointed at
          the least likely place they were. Two fields that looked broken and
          one hidden set that worked is a bad combination regardless of the
          copy. One set of fields, in the form, is unambiguous.

          The map is still interactive — clicking it is not required, and the
          pickers fly it to each new point. */}
      <aside className="flex w-full shrink-0 flex-col border-t border-white/10 bg-[#0D0D0D] lg:w-[440px] lg:border-l lg:border-t-0">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {selectedCar && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
              <div className="flex min-w-0 items-center gap-3">
                {selectedCar.image_url && (
                  <SkeletonImage
                    src={selectedCar.image_url}
                    alt={`${selectedCar.make} ${selectedCar.model}`}
                    containerClassName="h-11 w-16 shrink-0 rounded-lg"
                    className="h-11 w-16 rounded-lg object-cover"
                  />
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">
                    {selectedCar.make} {selectedCar.model}
                  </p>
                  <p className="text-xs text-neutral-400">
                    {formatWholeNumber(getDailyRate(selectedCar.price))} €/day
                  </p>
                </div>
              </div>
              <Link
                href="/showroom"
                className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-neutral-300 hover:bg-white/10"
              >
                Change
              </Link>
            </div>
          )}
          <HirePanel
            viewerId={viewerId}
            carId={selectedCar?.car_id ?? null}
            fromPoint={fromPoint}
            toPoint={toPoint}
            routeInfo={routeInfo}
            routeLoading={routeLoading}
            map={map}
            renderPickupField={() => (
              <MapSearchBar
                map={map}
                onSelect={handlePickup}
                placeholder="Search your pickup…"
                value={fromPoint?.label}
                onClear={clearPickup}
              />
            )}
            renderDropoffField={() => (
              <MapSearchBar
                map={map}
                onSelect={handleDropoff}
                placeholder="Search your drop-off…"
                value={toPoint?.label}
                onClear={clearDropoff}
              />
            )}
          />
        </div>
      </aside>
    </div>
  );
}

function Fallback({ text }: { text: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#0D0D0D]">
      <span className="text-[13px] text-[#6B6B6B]">{text}</span>
    </div>
  );
}
