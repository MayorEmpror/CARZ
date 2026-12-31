"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Popup,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLng } from "@/lib/hire/geo";

interface LiveTripMapProps {
  pickup: LatLng & { label: string };
  dropoff: LatLng & { label: string };
  driverPosition: LatLng | null;
  heading?: number | null;
  routePoints?: LatLng[];
  breadcrumbs?: LatLng[];
  followDriver?: boolean;
  recenterSignal?: number;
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
  const rotation = Number.isFinite(heading ?? NaN) ? Number(heading) : 0;
  return L.divIcon({
    className: "",
    html: `<div style="width:32px;height:32px;border-radius:9999px;background:#ffffff;border:3px solid #10b981;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 9px rgba(16,185,129,0.22);transform:rotate(${rotation}deg);transition:transform 0.3s ease;">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="#09090b"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg>
    </div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function FitBounds({
  pickup,
  dropoff,
  recenterSignal,
}: {
  pickup: LatLng;
  dropoff: LatLng;
  recenterSignal?: number;
}) {
  const map = useMap();
  const fittedRef = useRef(false);

  useEffect(() => {
    if (fittedRef.current && !recenterSignal) return;
    fittedRef.current = true;
    const bounds = L.latLngBounds(
      [pickup.lat, pickup.lng],
      [dropoff.lat, dropoff.lng],
    );
    map.fitBounds(bounds, { padding: [64, 64], maxZoom: 15 });
  }, [map, pickup.lat, pickup.lng, dropoff.lat, dropoff.lng, recenterSignal]);

  return null;
}

function FollowDriver({
  position,
  enabled,
}: {
  position: LatLng | null;
  enabled: boolean;
}) {
  const map = useMap();

  useEffect(() => {
    if (!enabled || !position) return;
    map.panTo([position.lat, position.lng], { animate: true, duration: 0.7 });
  }, [map, position?.lat, position?.lng, enabled]);

  return null;
}

/**
 * Smoothly interpolates the displayed car marker position between server
 * updates so 1 Hz socket ticks look like fluid movement on the map.
 */
function useInterpolatedPosition(target: LatLng | null): LatLng | null {
  const [display, setDisplay] = useState<LatLng | null>(target);
  const currentRef = useRef<LatLng | null>(target);

  useEffect(() => {
    if (!target) return;
    const start = currentRef.current ?? target;
    const distSq =
      (target.lat - start.lat) ** 2 + (target.lng - start.lng) ** 2;

    if (distSq === 0) {
      currentRef.current = target;
      return;
    }

    const durationMs = 850;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = {
        lat: start.lat + (target.lat - start.lat) * eased,
        lng: start.lng + (target.lng - start.lng) * eased,
      };
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  return display ?? target;
}

export default function LiveTripMap({
  pickup,
  dropoff,
  driverPosition,
  heading,
  routePoints,
  breadcrumbs,
  followDriver = false,
  recenterSignal = 0,
}: LiveTripMapProps) {
  const smoothPos = useInterpolatedPosition(driverPosition);
  const pickupIcon = useMemo(() => makeDotIcon("#34d399", 14), []);
  const dropoffIcon = useMemo(() => makeDotIcon("#f87171", 14), []);
  const carIcon = useMemo(() => makeCarIcon(heading), [heading]);

  const plannedPolyline = useMemo<[number, number][]>(() => {
    if (routePoints && routePoints.length >= 2) {
      return routePoints.map((p) => [p.lat, p.lng]);
    }
    return [
      [pickup.lat, pickup.lng],
      [dropoff.lat, dropoff.lng],
    ];
  }, [routePoints, pickup, dropoff]);

  const traveledPolyline = useMemo<[number, number][]>(() => {
    if (!breadcrumbs || breadcrumbs.length < 2) return [];
    return breadcrumbs.map((p) => [p.lat, p.lng]);
  }, [breadcrumbs]);

  const center: [number, number] = [
    (pickup.lat + dropoff.lat) / 2,
    (pickup.lng + dropoff.lng) / 2,
  ];

  return (
    <MapContainer
      center={center}
      zoom={12}
      className="h-full w-full bg-[#0a0a0c] dark-osm-tiles"
      zoomControl={false}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, Tiles style by <a href="https://www.hotosm.org/">HOT</a>'
        url="https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png"
        subdomains="abc"
        maxZoom={19}
      />
      <FitBounds pickup={pickup} dropoff={dropoff} recenterSignal={recenterSignal} />
      <FollowDriver position={smoothPos} enabled={followDriver} />

      {/* Planned route */}
      <Polyline
        positions={plannedPolyline}
        pathOptions={{ color: "#94a3b8", weight: 3, opacity: 0.65, dashArray: "6 8" }}
      />

      {/* Driven live breadcrumb trail */}
      {traveledPolyline.length >= 2 && (
        <Polyline
          positions={traveledPolyline}
          pathOptions={{ color: "#10b981", weight: 5, opacity: 0.92 }}
        />
      )}

      <Marker position={[pickup.lat, pickup.lng]} icon={pickupIcon}>
        <Popup>Pickup: {pickup.label}</Popup>
      </Marker>
      <Marker position={[dropoff.lat, dropoff.lng]} icon={dropoffIcon}>
        <Popup>Drop-off: {dropoff.label}</Popup>
      </Marker>
      {smoothPos && (
        <Marker position={[smoothPos.lat, smoothPos.lng]} icon={carIcon}>
          <Popup>Driver live location</Popup>
        </Marker>
      )}
    </MapContainer>
  );
}
