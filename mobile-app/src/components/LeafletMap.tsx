import { useEffect, useRef } from "react";
import L from "leaflet";
import type { LatLng } from "../types";

interface LeafletMapProps {
  pickup?: (LatLng & { label?: string }) | null;
  dropoff?: (LatLng & { label?: string }) | null;
  driverPosition?: LatLng | null;
  heading?: number | null;
  routePoints?: LatLng[];
  breadcrumbs?: LatLng[];
  followDriver?: boolean;
  recenterSignal?: number;
  onMapClick?: (latlng: LatLng) => void;
  className?: string;
}

function makeDotIcon(color: string, size = 14) {
  return L.divIcon({
    className: "",
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2.5px solid #09090b;box-shadow:0 0 0 4px ${color}33;"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function makeCarIcon(heading?: number | null) {
  const rot = Number.isFinite(heading ?? NaN) ? Number(heading) : 0;
  return L.divIcon({
    className: "",
    html: `<div style="width:32px;height:32px;border-radius:9999px;background:#ffffff;border:3px solid #10b981;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 9px rgba(16,185,129,0.22);transform:rotate(${rot}deg);transition:transform 0.3s ease;">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="#09090b"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg>
    </div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

export default function LeafletMap({
  pickup,
  dropoff,
  driverPosition,
  heading,
  routePoints,
  breadcrumbs,
  followDriver = false,
  recenterSignal = 0,
  onMapClick,
  className = "h-full w-full",
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pickupMarkerRef = useRef<L.Marker | null>(null);
  const dropoffMarkerRef = useRef<L.Marker | null>(null);
  const carMarkerRef = useRef<L.Marker | null>(null);
  const plannedLineRef = useRef<L.Polyline | null>(null);
  const crumbLineRef = useRef<L.Polyline | null>(null);
  const fittedRef = useRef(false);
  const onClickRef = useRef(onMapClick);
  const animRafRef = useRef<number | null>(null);
  const currentCarPosRef = useRef<LatLng | null>(null);

  onClickRef.current = onMapClick;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = pickup
      ? [pickup.lat, pickup.lng]
      : [24.8607, 67.0011];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: 12,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", {
      subdomains: "abc",
      maxZoom: 19,
    }).addTo(map);

    map.on("click", (e: L.LeafletMouseEvent) => {
      onClickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
    });

    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 120);

    return () => {
      if (animRafRef.current != null) cancelAnimationFrame(animRafRef.current);
      map.remove();
      mapRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  // Pickup marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!pickup) {
      pickupMarkerRef.current?.remove();
      pickupMarkerRef.current = null;
      return;
    }
    if (!pickupMarkerRef.current) {
      pickupMarkerRef.current = L.marker([pickup.lat, pickup.lng], {
        icon: makeDotIcon("#34d399", 14),
      }).addTo(map);
    } else {
      pickupMarkerRef.current.setLatLng([pickup.lat, pickup.lng]);
    }
    if (pickup.label) pickupMarkerRef.current.bindPopup(`Pickup: ${pickup.label}`);
  }, [pickup?.lat, pickup?.lng, pickup?.label]);

  // Drop-off marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!dropoff) {
      dropoffMarkerRef.current?.remove();
      dropoffMarkerRef.current = null;
      return;
    }
    if (!dropoffMarkerRef.current) {
      dropoffMarkerRef.current = L.marker([dropoff.lat, dropoff.lng], {
        icon: makeDotIcon("#f87171", 14),
      }).addTo(map);
    } else {
      dropoffMarkerRef.current.setLatLng([dropoff.lat, dropoff.lng]);
    }
    if (dropoff.label) dropoffMarkerRef.current.bindPopup(`Drop-off: ${dropoff.label}`);
  }, [dropoff?.lat, dropoff?.lng, dropoff?.label]);

  // Planned route polyline
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pts: [number, number][] =
      routePoints && routePoints.length >= 2
        ? routePoints.map((p) => [p.lat, p.lng])
        : pickup && dropoff
          ? [
              [pickup.lat, pickup.lng],
              [dropoff.lat, dropoff.lng],
            ]
          : [];

    if (pts.length < 2) {
      plannedLineRef.current?.remove();
      plannedLineRef.current = null;
      return;
    }
    if (!plannedLineRef.current) {
      plannedLineRef.current = L.polyline(pts, {
        color: "#94a3b8",
        weight: 3,
        opacity: 0.7,
        dashArray: "6 8",
      }).addTo(map);
    } else {
      plannedLineRef.current.setLatLngs(pts);
    }
  }, [routePoints, pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]);

  // Live driven breadcrumb trail
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!breadcrumbs || breadcrumbs.length < 2) {
      crumbLineRef.current?.remove();
      crumbLineRef.current = null;
      return;
    }
    const pts: [number, number][] = breadcrumbs.map((p) => [p.lat, p.lng]);
    if (!crumbLineRef.current) {
      crumbLineRef.current = L.polyline(pts, {
        color: "#10b981",
        weight: 5,
        opacity: 0.92,
      }).addTo(map);
    } else {
      crumbLineRef.current.setLatLngs(pts);
    }
  }, [breadcrumbs]);

  // Smoothly animated car marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!driverPosition) {
      carMarkerRef.current?.remove();
      carMarkerRef.current = null;
      currentCarPosRef.current = null;
      return;
    }

    const icon = makeCarIcon(heading);
    if (!carMarkerRef.current) {
      carMarkerRef.current = L.marker([driverPosition.lat, driverPosition.lng], {
        icon,
        zIndexOffset: 500,
      }).addTo(map);
      currentCarPosRef.current = driverPosition;
      return;
    }
    carMarkerRef.current.setIcon(icon);

    const start = currentCarPosRef.current ?? driverPosition;
    const distSq = (driverPosition.lat - start.lat) ** 2 + (driverPosition.lng - start.lng) ** 2;
    if (distSq === 0) return;

    if (animRafRef.current != null) cancelAnimationFrame(animRafRef.current);
    const startTs = performance.now();
    const duration = 850;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = {
        lat: start.lat + (driverPosition.lat - start.lat) * eased,
        lng: start.lng + (driverPosition.lng - start.lng) * eased,
      };
      currentCarPosRef.current = next;
      carMarkerRef.current?.setLatLng([next.lat, next.lng]);
      if (t < 1) {
        animRafRef.current = requestAnimationFrame(step);
      }
    };
    animRafRef.current = requestAnimationFrame(step);

    if (followDriver) {
      map.panTo([driverPosition.lat, driverPosition.lng], { animate: true, duration: 0.65 });
    }
  }, [driverPosition?.lat, driverPosition?.lng, heading, followDriver]);

  // Fit bounds once or when recenter is triggered
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (fittedRef.current && recenterSignal === 0) return;

    if (pickup && dropoff) {
      fittedRef.current = true;
      map.fitBounds(
        L.latLngBounds([pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]),
        { padding: [52, 52], maxZoom: 15 },
      );
    } else if (pickup) {
      fittedRef.current = true;
      map.setView([pickup.lat, pickup.lng], 13);
    }
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng, recenterSignal]);

  return <div ref={containerRef} className={`${className} dark-osm-tiles`} />;
}
