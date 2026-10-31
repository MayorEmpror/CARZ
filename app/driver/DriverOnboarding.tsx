'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  geocodePlace,
  saveDriverProfile,
  type GeocodedPlace,
} from '@/lib/api/hire';
import type { DriverProfile } from '@/lib/types';

/**
 * ─────────────────────────────────────────────────────────────────────────
 * DRIVER ONBOARDING  (shown on /driver until a service area exists)
 * ─────────────────────────────────────────────────────────────────────────
 * Before this existed, a driver registered an account and was immediately sent
 * every ride request on the platform, including ones in other countries. The
 * fix is to make onboarding the gate: a driver sets where they work, and only
 * then does the fan-out (app/api/hire/orders/route.ts) consider notifying them.
 *
 * So this is not a "complete your profile" nudge. Until it is saved, the
 * driver's `driver_profiles` row does not exist and they receive NOTHING — the
 * dashboard below it would be permanently empty, which is why the dashboard is
 * replaced by this screen rather than shown behind it.
 *
 * What it collects:
 *   • home city   — geocoded, because the fan-out compares coordinates
 *   • radius      — how far they'll travel, capped at 500 km in the schema
 *   • availability — an explicit yes/no, not inferred from having a profile
 *
 * The city lookup goes through /api/driver/geocode rather than calling
 * Nominatim from the browser, because Nominatim's usage policy requires a
 * descriptive User-Agent and a browser cannot send one.
 * ─────────────────────────────────────────────────────────────────────────
 */

// Leaflet touches `window`, so it can only load in the browser.
const TripMap = dynamic(() => import('../showroom/[id]/services/Maps'), {
  ssr: false,
  loading: () => <MapFallback text="Loading map…" />,
});

export interface DriverOnboardingProps {
  driverName: string;
  /** Called once a profile exists, so the dashboard can take over. */
  onComplete: (profile: DriverProfile) => void;
  /** Pre-fill when re-editing an existing profile rather than first-time onboarding. */
  existing?: DriverProfile | null;
}

/** Radius presets, in km. The free-text box accepts anything in the schema's range. */
const RADIUS_PRESETS = [10, 25, 50, 100] as const;

export default function DriverOnboarding({
  driverName,
  onComplete,
  existing,
}: DriverOnboardingProps) {
  const [suggestions, setSuggestions] = useState<GeocodedPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Guards the geocode race. Typing "Lahore" fires a request; if the driver then
  // types "Lahor" and types again, two requests are in flight and they can
  // resolve out of order — the slower first one would overwrite the newer
  // results with stale suggestions. Each search takes a ticket; only the
  // response matching the latest ticket is allowed to set state.
  const searchTicket = useRef(0);

  // Re-editing: prefill from the stored profile rather than making the driver
  // retype the city they set last month. The coordinates come from the profile,
  // not a fresh geocode, so the map doesn't move on save.
  //
  // Done by INITIALISING state from `existing` rather than in an effect. An
  // effect that calls setState synchronously runs after the first paint, so the
  // form would render empty and then visibly fill in — a flash on every edit
  // visit. The prop is only read on mount here by design: this screen is either
  // first-time onboarding (no profile) or an explicit edit, and remounting (via
  // key) is how a fresh edit is started.
  const [place, setPlace] = useState<GeocodedPlace | null>(
    existing
      ? {
          label: existing.home_label,
          latitude: Number(existing.home_latitude),
          longitude: Number(existing.home_longitude),
        }
      : null
  );
  const [query, setQuery] = useState(existing?.home_label ?? '');
  const [radiusText, setRadiusText] = useState(
    existing ? String(Number(existing.service_radius_km)) : '25'
  );
  const [isAvailable, setIsAvailable] = useState(existing?.is_available ?? true);

  // ── City search ─────────────────────────────────────────────────────────
  const search = useCallback(async (term: string) => {
    const trimmed = term.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }

    const ticket = ++searchTicket.current;
    setSearching(true);
    setSearchError(null);

    try {
      const results = await geocodePlace(trimmed);

      // Dropped if a newer search started while this one was in flight.
      if (ticket !== searchTicket.current) return;

      setSuggestions(results);
      if (results.length === 0) {
        setSearchError(`We couldn't find "${trimmed}". Try a different spelling.`);
      }
    } catch (err) {
      if (ticket !== searchTicket.current) return;
      setSearchError(
        err instanceof Error ? err.message : 'City lookup failed — try again'
      );
    } finally {
      // Same guard: a stale request must not clear the spinner belonging to the
      // search that's actually running.
      if (ticket === searchTicket.current) setSearching(false);
    }
  }, []);

  // Debounced so typing a city name doesn't fire a Nominatim request per
  // keystroke. 450ms is long enough to skip the intermediate prefixes and short
  // enough that the dropdown feels immediate.
  useEffect(() => {
    // Don't re-search once a city is chosen — the query then holds a confirmed
    // label, and searching again would immediately re-open the dropdown the
    // driver just dismissed by picking.
    if (place) return;

    const handle = setTimeout(() => void search(query), 450);
    return () => clearTimeout(handle);
  }, [query, place, search]);

  const choosePlace = (candidate: GeocodedPlace) => {
    // Bumping the ticket cancels any in-flight search, so results can't land
    // after the driver has picked and re-open the dropdown.
    searchTicket.current++;
    setPlace(candidate);
    setQuery(candidate.label);
    setSuggestions([]);
    setSearchError(null);
  };

  // ── Save ────────────────────────────────────────────────────────────────
  const canSave = place != null && !saving;

  const handleSave = async () => {
    if (!place) {
      setSaveError('Pick the city you drive in first');
      return;
    }

    // Number() rather than trusting the text: the driver may have typed "25 km".
    // NaN is rejected by the API with a message naming the range, but catching
    // it here avoids a pointless round trip and gives a clearer error.
    const parsedRadius = Number(radiusText);
    if (!Number.isFinite(parsedRadius) || parsedRadius <= 0 || parsedRadius > 500) {
      setSaveError('Your radius must be between 1 and 500 km');
      return;
    }

    setSaving(true);
    setSaveError(null);

    try {
      const profile = await saveDriverProfile({
        home_label: place.label,
        home_latitude: place.latitude,
        home_longitude: place.longitude,
        service_radius_km: parsedRadius,
        is_available: isAvailable,
      });

      // Hand off to the dashboard. Same tab, no reload — the profile is already
      // in memory, so the dashboard doesn't refetch it.
      onComplete(profile);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Could not save your service area'
      );
      setSaving(false);
    }
  };

  return (
    <div className="h-screen w-screen overflow-y-auto bg-black font-sans">
      <div className="mx-auto grid min-h-screen max-w-[1920px] grid-cols-2">
        {/* ── Form ── */}
        <section className="flex flex-col justify-center px-10 py-12">
          <div className="mx-auto w-full max-w-md">
            <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-widest text-[#8C7CFF]">
              Step 1 of 1
            </p>
            <h1 className="text-[30px] font-bold leading-tight tracking-tight text-[#F5F5F5]">
              Where do you drive?
            </h1>
            <p className="mt-2.5 text-[14px] leading-relaxed text-[#A3A3A3]">
              Hi {driverName.split(' ')[0]}. Tell us the city you work in and how
              far you&apos;ll travel. You&apos;ll only be notified about ride
              requests that start inside that area — no more jobs from other
              countries.
            </p>

            {/* City */}
            <div className="mt-8">
              <label className="mb-2 block text-[12px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
                Your city
              </label>

              <div className="relative">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    // Typing invalidates a previously chosen city: the coordinates
                    // on `place` now describe somewhere the driver is no longer
                    // asking about, and saving would silently onboard them at the
                    // old location.
                    setPlace(null);
                    setSuggestions([]);
                  }}
                  onFocus={() => {
                    // Re-open the dropdown for the current query so a driver can
                    // change their mind after picking.
                    if (place) void search(query);
                  }}
                  placeholder="Search for a city…"
                  autoComplete="off"
                  className="w-full rounded-xl border border-white/15 bg-white/[0.04] px-4 py-3 text-[14px] text-[#F5F5F5] outline-none transition-colors placeholder:text-[#4A4A4A] focus:border-[#8C7CFF]"
                />

                {suggestions.length > 0 && (
                  <ul className="absolute z-[1300] mt-1.5 w-full overflow-hidden rounded-xl border border-white/15 bg-[#141414] shadow-2xl">
                    {suggestions.map((candidate) => (
                      <li key={`${candidate.latitude},${candidate.longitude}`}>
                        <button
                          type="button"
                          onClick={() => choosePlace(candidate)}
                          className="w-full px-4 py-2.5 text-left text-[13.5px] text-[#A3A3A3] transition-colors hover:bg-white/10 hover:text-[#F5F5F5]"
                        >
                          {candidate.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {searching && (
                <p className="mt-1.5 text-[12px] text-[#6B6B6B]">Searching…</p>
              )}
              {searchError && (
                <p className="mt-1.5 text-[12px] text-red-400">{searchError}</p>
              )}
              {place && !searching && (
                <p className="mt-1.5 text-[12px] text-[#34D399]">
                  Driving in {place.label}
                </p>
              )}
            </div>

            {/* Radius */}
            <div className="mt-6">
              <label className="mb-2 block text-[12px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
                How far will you travel?
              </label>

              <div className="mb-2.5 flex flex-wrap gap-2">
                {RADIUS_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRadiusText(String(preset))}
                    className={`rounded-lg border px-3.5 py-2 text-[13px] font-semibold transition-colors ${
                      Number(radiusText) === preset
                        ? 'border-[#8C7CFF] bg-[#8C7CFF]/15 text-[#F5F5F5]'
                        : 'border-white/15 bg-white/[0.03] text-[#A3A3A3] hover:bg-white/10'
                    }`}
                  >
                    {preset} km
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={radiusText}
                  onChange={(e) => setRadiusText(e.target.value)}
                  className="w-28 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-[14px] text-[#F5F5F5] outline-none transition-colors focus:border-[#8C7CFF]"
                />
                <span className="text-[13px] text-[#6B6B6B]">
                  km from {place ? place.label.split(',')[0] : 'your city'}
                </span>
              </div>
            </div>

            {/* Availability */}
            <label className="mt-6 flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3.5">
              <input
                type="checkbox"
                checked={isAvailable}
                onChange={(e) => setIsAvailable(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#34D399]"
              />
              <span className="text-[13px] leading-relaxed text-[#A3A3A3]">
                <span className="font-semibold text-[#F5F5F5]">
                  Taking requests now
                </span>
                <br />
                Turn this off to go offline without losing your service area.
              </span>
            </label>

            {saveError && (
              <p className="mt-4 rounded-lg border border-red-500/20 bg-red-500/[0.08] px-3.5 py-2.5 text-[12.5px] text-red-400">
                {saveError}
              </p>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={!canSave}
              className="mt-6 w-full rounded-xl bg-[#34D399] px-4 py-3.5 text-[14px] font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? 'Saving…' : existing ? 'Update service area' : 'Start receiving requests'}
            </button>
          </div>
        </section>

        {/* ── Map preview ── */}
        <section className="relative min-h-[400px] bg-[#0D0D0D]">
          <div className="absolute inset-0">
            <TripMap
              route={null}
              fuelStops={[]}
              // Only one point (the chosen city), so no route is drawn — this is
              // a locator, not a trip preview. The map falls back to its default
              // view until a city is picked.
              fromPoint={
                place
                  ? { point: { lat: place.latitude, lng: place.longitude }, label: place.label }
                  : null
              }
              toPoint={null}
              onMapReady={(instance) => {
                if (!instance || !place) return;
                // Zoom to a city, not the whole world: 11 shows the metro area,
                // which is roughly the scale a service radius lives at.
                instance.setView([place.latitude, place.longitude], 11);
              }}
            />
          </div>

          {/* The radius as a visible circle once a city is chosen, so the driver
              can see what they just agreed to rather than trusting a number. */}
          {place && (
            <div className="pointer-events-none absolute left-5 top-5 z-[1200] rounded-xl border border-white/10 bg-black/70 px-4 py-3 backdrop-blur-xl">
              <p className="text-[11px] uppercase tracking-wide text-[#6B6B6B]">
                Your service area
              </p>
              <p className="mt-0.5 text-[15px] font-bold text-[#F5F5F5]">
                {radiusText || 0} km around {place.label.split(',')[0]}
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function MapFallback({ text }: { text: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#0D0D0D]">
      <span className="text-[13px] text-[#6B6B6B]">{text}</span>
    </div>
  );
}
