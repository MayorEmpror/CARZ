'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * ─────────────────────────────────────────────────────────────────────────
 * SETUP (no API key, no billing card required)
 * ─────────────────────────────────────────────────────────────────────────
 * 1. npm install leaflet react-leaflet
 *    npm install -D @types/leaflet
 * 2. This file is imported with next/dynamic + ssr:false from Services.tsx
 *    (Leaflet touches `window`, so it can't run during server rendering.)
 *
 * Tiles:    OpenStreetMap standard tiles (free, no key)
 * Geocoding: OSM Nominatim (free, no key)           https://nominatim.org
 * Routing:   OSRM public demo server (free, no key) https://project-osrm.org
 *   NOTE: both Nominatim's and OSRM's public endpoints have soft rate limits
 *   (~1 req/sec) and ask you to identify your app. Fine for dev/light
 *   traffic. For production-scale volume, self-host either one or switch to
 *   a keyed provider (Mapbox, Google, HERE, etc).
 *
 * WHY NOT A "FREE DARK BASEMAP"?
 *   This previously used CARTO's dark_all raster tiles, documented as needing
 *   no API key. That is no longer true: the endpoint now returns HTTP 200 with
 *   a 2.5KB watermarked PNG reading "API KEY REQUIRED" instead of map data.
 *   The failure is silent — status 200, tiles "load", only the pixels are
 *   wrong — so it must be checked visually, not by status code.
 *   The replacement is the standard OSM raster tile layer. It is keyless and
 *   genuinely free, but it is a LIGHT theme, so the dark UI around it needed
 *   reconciling: the tile layer is wrapped in a CSS filter that inverts and
 *   re-tints it back to a dark basemap. See DARK_TILE_FILTER below for the
 *   exact transform and what each channel is doing.
 * ─────────────────────────────────────────────────────────────────────────
 */

const ACCENT = '#8C7CFF';
const GOLD = '#F5C542';
const MIN_ZOOM = 3;
const WORLD_BOUNDS = L.latLngBounds([-85, -180], [85, 180]);

/**
 * CSS filter turning the light OSM raster basemap into a dark one.
 *
 *   invert(1)          — flips white roads/background to black
 *   hue-rotate(180deg) — restores the hue colours that invert swapped
 *                       (e.g. OSM's blue water comes back blue, not orange)
 *   brightness(.92) contrast(1.05) saturate(.85)
 *                     — pulls the result slightly dimmer and less garish than a
 *                       pure inversion, which otherwise blows out the labels
 *   A translucent dark overlay sits on top of this (see TILE_TINT below) to
 *   re-seat the contrast against the app's #0D0D0D panels.
 *
 * Trade-off worth knowing: filtering raster tiles is a genuine approximation,
 * not real cartography. Road hierarchy and label priority stay correct, but
 * landuse greens/blues are approximate. If this ever needs to be pixel-true,
 * the move is a vector basemap (OpenFreeMap via MapLibre) rather than tuning
 * this filter further.
 */
const DARK_TILE_FILTER =
  'invert(1) hue-rotate(180deg) brightness(0.92) contrast(1.05) saturate(0.85)';

/** Overlay colour laid over the filtered tiles to match the app's palette. */
const TILE_TINT = 'rgba(10,10,14,0.18)';

// Default view shown before any trip/rental route has loaded — Manhattan, NYC.
const MANHATTAN_CENTER: [number, number] = [40.7831, -73.9712];
const DEFAULT_ZOOM = 12;
const ROUTE_ZOOM = 15;

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RoutePoint extends LatLng {
  label: string;
  time: string;
  address: string;
}

export interface TripRoute {
  start: RoutePoint;
  stop: RoutePoint;
  finish: RoutePoint;
}

export interface SearchPoint {
  point: LatLng;
  label: string;
}

// Result handed back up once a from/to route has been calculated.
export interface RouteInfo {
  distanceKm: number;
  durationMin: number;
  alternativeCount: number;
}

interface TripMapProps {
  /** Optional — when omitted, the map just shows the default Manhattan, NYC view. */
  route?: TripRoute | null;
  fuelStops?: LatLng[];
  /** Route search — when both are set, a driving route is fetched and drawn in gold. */
  fromPoint?: SearchPoint | null;
  toPoint?: SearchPoint | null;
  onRouteInfo?: (info: RouteInfo | null) => void;
  onRouteLoadingChange?: (loading: boolean) => void;
  onMapReady?: (map: L.Map) => void;
}

interface GeocodeResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

interface OsrmRoute {
  geometry: { coordinates: [number, number][] };
  distance: number; // meters
  duration: number; // seconds
}

interface OsrmResponse {
  code: string;
  routes: OsrmRoute[];
}

// Build a small colored SVG marker as a data URI — no external icon assets.
function svgIcon(svg: string, size: [number, number]): L.Icon {
  return L.icon({
    iconUrl: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
    iconSize: size,
    iconAnchor: [size[0] / 2, size[1] / 2],
  });
}

const dotIcon = svgIcon(
  `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8" fill="${ACCENT}" stroke="white" stroke-width="2"/></svg>`,
  [20, 20]
);

const ringIcon = svgIcon(
  `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><circle cx="11" cy="11" r="7" fill="white" stroke="${ACCENT}" stroke-width="3"/></svg>`,
  [22, 22]
);

const squareIcon = svgIcon(
  `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18"><rect x="2" y="2" width="14" height="14" rx="3" fill="${ACCENT}" stroke="white" stroke-width="2"/></svg>`,
  [18, 18]
);

const fuelIcon = svgIcon(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#EB5C7A" stroke="#151622" stroke-width="2"/><path d="M8 7h6v10H8z" fill="none" stroke="white" stroke-width="1.4"/><path d="M8 11h6" stroke="white" stroke-width="1.4"/></svg>`,
  [24, 24]
);

// "From" pin — green, planted at the route search start.
const fromPinIcon = svgIcon(
  `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="40" viewBox="0 0 28 40"><path d="M14 0C6.3 0 0 6.3 0 14c0 9.8 14 26 14 26s14-16.2 14-26C28 6.3 21.7 0 14 0z" fill="#34D399" stroke="#151622" stroke-width="1.5"/><circle cx="14" cy="14" r="5.5" fill="white"/></svg>`,
  [28, 40]
);

// "To" pin — gold, matches the route highlight color.
const toPinIcon = svgIcon(
  `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="42" viewBox="0 0 30 42"><path d="M15 0C6.7 0 0 6.7 0 15c0 10.5 15 27 15 27s15-16.5 15-27C30 6.7 23.3 0 15 0z" fill="${GOLD}" stroke="#151622" stroke-width="1.5"/><circle cx="15" cy="15" r="6" fill="#151622"/></svg>`,
  [30, 42]
);

// Fits the map view to the trip-detail route bounds once, on load.
function FitBounds({ points }: { points: LatLng[] }) {
  const map = useMap();
  const didFit = useRef(false);

  useEffect(() => {
    if (didFit.current || !points.length) return;
    const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]));
    // Cap how far fitBounds is allowed to zoom in. Without this, a route
    // whose points are identical or nearly identical (e.g. a rental record
    // missing real pickup/dropoff coordinates) makes Leaflet zoom all the
    // way to max zoom on a single spot — which just looks like a solid
    // black/blank tile with a lone marker on it.
    map.fitBounds(bounds, { padding: [56, 56], maxZoom: ROUTE_ZOOM });
    didFit.current = true;
  }, [map, points]);

  return null;
}

// Hands the Leaflet map instance up to whoever rendered <TripMap onMapReady={...} />
function MapInstanceGrabber({ onReady }: { onReady?: (map: L.Map) => void }) {
  const map = useMap();
  useEffect(() => {
    onReady?.(map);
  }, [map, onReady]);
  return null;
}

// Leaflet measures its container's size at the instant it initializes. In a
// CSS grid/flex layout the container isn't always fully sized yet at that
// exact moment (fonts/layout can still be settling), so the map can paint
// tiles for the wrong size and appear blank until something — like a search
// triggering flyTo — forces a recalculation. This forces that recalculation
// proactively: once right after mount (plus a couple of short-delay retries
// to catch any late layout shifts), and again on every window resize.
function InvalidateOnMount() {
  const map = useMap();

  useEffect(() => {
    // invalidateSize() alone can no-op: it only re-triggers Leaflet's tile
    // update if it thinks the container's *size* changed. But the actual
    // bug here is that tiles never painted correctly in the first place
    // (the map mounted a beat before its CSS-grid parent settled into its
    // final size), even though the size now reads correctly. A search
    // fixes it because flyTo() unconditionally forces Leaflet to re-run
    // its tile-layer update as part of panning/zooming. We replicate that
    // here with a zero-distance pan, which forces the same unconditional
    // refresh without visibly moving the map.
    const forceRedraw = () => {
      map.invalidateSize({ pan: false });
      map.panBy([1, 0], { animate: false });
      map.panBy([-1, 0], { animate: false });
    };

    forceRedraw();
    const t1 = setTimeout(forceRedraw, 150);
    const t2 = setTimeout(forceRedraw, 500);

    const handleResize = () => forceRedraw();
    window.addEventListener('resize', handleResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => forceRedraw());
      observer.observe(map.getContainer());
    }

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [map]);

  return null;
}

// ---------------------------------------------------------------------------
// SearchBar — exported so it can be rendered wherever it fits in your layout
// (top bar, a side panel, etc) instead of floating over the map.
// Give it the map instance via `map` to fly the view there on selection;
// `onSelect` reports the picked point back to whoever owns the state.
// ---------------------------------------------------------------------------
interface SearchBarProps {
  map: L.Map | null;
  onSelect: (point: LatLng, label: string) => void;
  placeholder?: string;
  /** Controlled value, useful for showing a currently-selected label. Optional. */
  value?: string;
  onClear?: () => void;
}

export function SearchBar({ map, onSelect, placeholder = 'Search for a location', value, onClear }: SearchBarProps) {
  const [query, setQuery] = useState(value ?? '');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the input in sync if the parent controls `value` (e.g. resetting on swap).
  useEffect(() => {
    if (value !== undefined) setQuery(value);
  }, [value]);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (query.trim().length < 3) {
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=5`,
          { headers: { Accept: 'application/json' } }
        );
        const data: GeocodeResult[] = await res.json();
        setResults(data);
        setOpen(true);
      } catch (err) {
        console.error('Geocoding error:', err);
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 350);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const handleSelect = useCallback(
    (result: GeocodeResult) => {
      const point: LatLng = { lat: parseFloat(result.lat), lng: parseFloat(result.lon) };
      setQuery(result.display_name);
      setResults([]);
      setOpen(false);
      onSelect(point, result.display_name);
      if (map) {
        map.flyTo([point.lat, point.lng], 13, { duration: 1.1 });
      }
    },
    [map, onSelect]
  );

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          background: 'rgba(255,255,255,0.06)',
          border: `1px solid ${open && results.length ? ACCENT : 'rgba(255,255,255,0.12)'}`,
          borderRadius: 10,
          padding: '8px 12px',
        }}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, marginRight: 8 }}>
          <circle cx="11" cy="11" r="7" stroke="rgba(255,255,255,0.5)" strokeWidth="2" />
          <path d="M21 21l-4.35-4.35" stroke="rgba(255,255,255,0.5)" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => results.length && setOpen(true)}
          placeholder={placeholder}
          style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: 'white', fontSize: 13.5 }}
        />
        {query && (
          <button
            onClick={() => {
              setQuery('');
              setResults([]);
              setOpen(false);
              onClear?.();
            }}
            style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', fontSize: 13, padding: 0, marginLeft: 6, flexShrink: 0 }}
            aria-label="Clear search"
          >
            ✕
          </button>
        )}
      </div>

      {open && (loading || results.length > 0) && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            right: 0,
            background: '#1b1c29',
            border: `1px solid ${ACCENT}`,
            borderRadius: 10,
            boxShadow: '0 8px 20px rgba(0,0,0,0.4)',
            maxHeight: 260,
            overflowY: 'auto',
            zIndex: 2000,
          }}
        >
          {loading && (
            <div style={{ padding: '10px 12px', fontSize: 13, color: 'rgba(255,255,255,0.5)' }}>Searching…</div>
          )}
          {!loading &&
            results.map((r) => (
              <div
                key={r.place_id}
                onClick={() => handleSelect(r)}
                style={{ padding: '10px 12px', fontSize: 13, color: 'white', cursor: 'pointer', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(140,124,255,0.15)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              >
                {r.display_name}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// RouteLayer — fetches a driving route (+ alternatives) from OSRM whenever
// both `from` and `to` are set, then renders the primary route as a glowing
// gold line (a soft wide underlay + a bright core on top) and any alternate
// routes as dimmed dashed lines underneath it. Also fits the map to the
// route bounds once it arrives.
// ---------------------------------------------------------------------------
interface RouteLayerProps {
  from: LatLng | null;
  to: LatLng | null;
  onRouteInfo?: (info: RouteInfo | null) => void;
  onLoadingChange?: (loading: boolean) => void;
}

function RouteLayer({ from, to, onRouteInfo, onLoadingChange }: RouteLayerProps) {
  const map = useMap();
  const [primary, setPrimary] = useState<[number, number][] | null>(null);
  const [alternates, setAlternates] = useState<[number, number][][]>([]);

  useEffect(() => {
    if (!from || !to) {
      setPrimary(null);
      setAlternates([]);
      onRouteInfo?.(null);
      return;
    }

    const controller = new AbortController();

    (async () => {
      onLoadingChange?.(true);
      try {
        const url =
          `https://router.project-osrm.org/route/v1/driving/` +
          `${from.lng},${from.lat};${to.lng},${to.lat}` +
          `?alternatives=true&overview=full&geometries=geojson`;

        const res = await fetch(url, { signal: controller.signal });
        const data: OsrmResponse = await res.json();

        if (data.code !== 'Ok' || !data.routes?.length) {
          setPrimary(null);
          setAlternates([]);
          onRouteInfo?.(null);
          return;
        }

        const [main, ...rest] = data.routes;
        const mainLatLngs = main.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]);
        const altLatLngs = rest.map((r) => r.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]));

        setPrimary(mainLatLngs);
        setAlternates(altLatLngs);
        onRouteInfo?.({
          distanceKm: main.distance / 1000,
          durationMin: main.duration / 60,
          alternativeCount: rest.length,
        });

        const bounds = L.latLngBounds(mainLatLngs);
        map.fitBounds(bounds, { padding: [72, 72], maxZoom: ROUTE_ZOOM });
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error('Routing error:', err);
          setPrimary(null);
          setAlternates([]);
          onRouteInfo?.(null);
        }
      } finally {
        onLoadingChange?.(false);
      }
    })();

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.lat, from?.lng, to?.lat, to?.lng, map]);

  return (
    <>
      {/* Alternate routes: dimmed, dashed, drawn first so the primary sits on top */}
      {alternates.map((path, i) => (
        <Polyline
          key={`alt-${i}`}
          positions={path}
          pathOptions={{ color: '#8B8FA3', weight: 3, opacity: 0.55, dashArray: '2 10' }}
        />
      ))}

      {/* Primary route glow: wide, soft, low-opacity underlay */}
      {primary && (
        <Polyline positions={primary} pathOptions={{ color: GOLD, weight: 14, opacity: 0.18, lineCap: 'round' }} />
      )}
      {primary && (
        <Polyline positions={primary} pathOptions={{ color: GOLD, weight: 7, opacity: 0.35, lineCap: 'round' }} />
      )}
      {/* Primary route core: bright gold line on top */}
      {primary && (
        <Polyline positions={primary} pathOptions={{ color: GOLD, weight: 4, opacity: 0.95, lineCap: 'round' }} />
      )}
    </>
  );
}

export default function TripMap({
  route = null,
  fuelStops = [],
  fromPoint = null,
  toPoint = null,
  onRouteInfo,
  onRouteLoadingChange,
  onMapReady,
}: TripMapProps) {
  // No trip route yet (e.g. first page load, before a rental is selected) —
  // fall back to a default Manhattan, NYC view instead of an empty map.
  const routePoints: LatLng[] = route ? [route.start, route.stop, route.finish] : [];
  const polylinePath: [number, number][] = routePoints.map((p) => [p.lat, p.lng]);
  const center: [number, number] = route ? [route.stop.lat, route.stop.lng] : MANHATTAN_CENTER;
  const zoom = route ? ROUTE_ZOOM : DEFAULT_ZOOM;

  return (
    <MapContainer
      center={center}
      zoom={zoom}
      minZoom={MIN_ZOOM}
      maxBounds={WORLD_BOUNDS}
      maxBoundsViscosity={1.0}
      worldCopyJump={false}
      keyboard={false}
      style={{ width: '100%', height: '100%', background: '#151622' }}
      zoomControl={true}
      attributionControl={true}
    >
      {/*
        Keyless raster basemap, darkened to match the app.

        The filter/tint are applied to a wrapper element around TileLayer
        rather than to the MapContainer itself — filtering the container would
        also invert the route polylines, the markers and every control inside
        it. Leaflet renders tiles into .leaflet-tile-pane, so wrapping just the
        tile layer is enough to catch them.

        The z-index is below the marker/overlay panes, which Leaflet already
        manages; this element only wraps the tile layer.
      */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 0,
          filter: DARK_TILE_FILTER,
        }}
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          maxZoom={19}
          noWrap={true}
          // The OSM tile usage policy requires a valid identifying Referer or
          // User-Agent. Requests from the browser carry one automatically;
          // this attribution string is also a policy requirement, so it is
          // deliberately left visible rather than stripped.
        />
      </div>

      {/* Re-seat contrast against the app's near-black panels. */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 1,
          background: TILE_TINT,
          pointerEvents: 'none',
        }}
      />

      <InvalidateOnMount />
      {route && <FitBounds points={routePoints} />}
      <MapInstanceGrabber onReady={onMapReady} />

      {route && (
        <>
          <Polyline positions={polylinePath} pathOptions={{ color: ACCENT, weight: 3, opacity: 0.9 }} />

          <Marker position={[route.start.lat, route.start.lng]} icon={dotIcon} />
          <Marker position={[route.stop.lat, route.stop.lng]} icon={ringIcon} />
          <Marker position={[route.finish.lat, route.finish.lng]} icon={squareIcon} />
        </>
      )}

      {fuelStops.map((stop, i) => (
        <Marker key={i} position={[stop.lat, stop.lng]} icon={fuelIcon} />
      ))}

      <RouteLayer
        from={fromPoint?.point ?? null}
        to={toPoint?.point ?? null}
        onRouteInfo={onRouteInfo}
        onLoadingChange={onRouteLoadingChange}
      />

      {fromPoint && <Marker position={[fromPoint.point.lat, fromPoint.point.lng]} icon={fromPinIcon} />}
      {toPoint && <Marker position={[toPoint.point.lat, toPoint.point.lng]} icon={toPinIcon} />}
    </MapContainer>
  );
}