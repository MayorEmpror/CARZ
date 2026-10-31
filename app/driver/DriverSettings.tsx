'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import {
  geocodePlace,
  saveDriverProfile,
  type GeocodedPlace,
} from '@/lib/api/hire';
import type { DriverProfile } from '@/lib/types';

/**
 * ─────────────────────────────────────────────────────────────────────────
 * DRIVER SETTINGS  (/driver → Settings)
 * ─────────────────────────────────────────────────────────────────────────
 * Where a driver changes the service area they onboarded with, and goes
 * offline.
 *
 * This is the edit counterpart of DriverOnboarding, and it deliberately
 * re-implements very little: the city lookup (geocodePlace) and the save
 * (saveDriverProfile) are the same shared client helpers onboarding uses, so the
 * two screens cannot disagree about how a service area is created or validated.
 *
 * Why it lives here rather than at /settings: that page is an empty stub
 * (app/settings/page.tsx returns null), which is where the customer and owner
 * panels currently point their Settings button. A driver sent there would arrive
 * at a blank screen. Wiring the real screen up here is the useful fix; making
 * /settings real for every role is a larger job and is out of scope here.
 *
 * Saving an edited area changes which future orders reach this driver, so the
 * screen states that explicitly rather than presenting it as a cosmetic change.
 * ─────────────────────────────────────────────────────────────────────────
 */

const RADIUS_PRESETS = [10, 25, 50, 100] as const;

export interface DriverSettingsProps {
  profile: DriverProfile | null;
  driverName: string;
  onSaved: (profile: DriverProfile) => void;
  onBack: () => void;
}

export default function DriverSettings({
  profile,
  driverName,
  onSaved,
  onBack,
}: DriverSettingsProps) {
  // Initialised from the profile for the same reason as in onboarding: an effect
  // that calls setState synchronously renders the form empty first and then
  // visibly fills it in.
  const [place, setPlace] = useState<GeocodedPlace | null>(
    profile
      ? {
          label: profile.home_label,
          latitude: Number(profile.home_latitude),
          longitude: Number(profile.home_longitude),
        }
      : null
  );
  const [query, setQuery] = useState(profile?.home_label ?? '');
  const [radiusText, setRadiusText] = useState(
    profile ? String(Number(profile.service_radius_km)) : '25'
  );
  const [isAvailable, setIsAvailable] = useState(profile?.is_available ?? true);

  const [suggestions, setSuggestions] = useState<GeocodedPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Same stale-response guard as onboarding: two in-flight searches can resolve
  // out of order, and the slower first one would overwrite the newer results.
  const searchTicket = useRef(0);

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
      if (ticket === searchTicket.current) setSearching(false);
    }
  }, []);

  // Debounced, and suppressed once a city is chosen — otherwise the dropdown
  // the driver just dismissed by picking would immediately reopen.
  useEffect(() => {
    if (place) return;
    const handle = setTimeout(() => void search(query), 450);
    return () => clearTimeout(handle);
  }, [query, place, search]);

  const choosePlace = (candidate: GeocodedPlace) => {
    searchTicket.current++;
    setPlace(candidate);
    setQuery(candidate.label);
    setSuggestions([]);
    setSearchError(null);
    setSaved(false);
  };

  const handleSave = async () => {
    if (!place) {
      setSaveError('Pick the city you drive in first');
      return;
    }

    const parsedRadius = Number(radiusText);
    if (
      !Number.isFinite(parsedRadius) ||
      parsedRadius <= 0 ||
      parsedRadius > 500
    ) {
      setSaveError('Your radius must be between 1 and 500 km');
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaved(false);

    try {
      const updated = await saveDriverProfile({
        home_label: place.label,
        home_latitude: place.latitude,
        home_longitude: place.longitude,
        service_radius_km: parsedRadius,
        is_available: isAvailable,
      });

      // Hand the new profile back up so the shell and any settings summary stay
      // in step without refetching.
      onSaved(updated);
      setSaved(true);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Could not save your settings'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto bg-black">
      <header className="shrink-0 border-b border-white/10 px-8 py-5">
        <button
          type="button"
          onClick={onBack}
          className="mb-3 flex items-center gap-1.5 text-[13px] text-[#6B6B6B] transition-colors hover:text-[#F5F5F5]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to ride requests
        </button>
        <h1 className="text-[24px] font-bold tracking-tight text-[#F5F5F5]">
          Settings
        </h1>
        <p className="mt-1 text-[13.5px] text-[#6B6B6B]">
          {driverName} &middot; manage where you drive and when you&apos;re
          available
        </p>
      </header>

      <div className="mx-auto w-full max-w-3xl px-8 py-8">
        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-[16px] font-bold text-[#F5F5F5]">Service area</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#A3A3A3]">
            You&apos;ll be notified about ride requests that{' '}
            <span className="text-[#F5F5F5]">start</span> within this area.
            Narrowing it means fewer notifications; widening it means more, from
            further away.
          </p>

          {/* City */}
          <div className="mt-6">
            <label className="mb-2 block text-[12px] font-semibold uppercase tracking-wide text-[#6B6B6B]">
              Your city
            </label>
            <div className="relative">
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  // Typing invalidates a chosen city: the stored coordinates now
                  // describe somewhere the driver is no longer asking about, so
                  // saving would silently keep them at the old location.
                  setPlace(null);
                  setSuggestions([]);
                  setSaved(false);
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
                  onClick={() => {
                    setRadiusText(String(preset));
                    setSaved(false);
                  }}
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
                onChange={(e) => {
                  setRadiusText(e.target.value);
                  setSaved(false);
                }}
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
              onChange={(e) => {
                setIsAvailable(e.target.checked);
                setSaved(false);
              }}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#34D399]"
            />
            <span className="text-[13px] leading-relaxed text-[#A3A3A3]">
              <span className="font-semibold text-[#F5F5F5]">
                Taking requests now
              </span>
              <br />
              Turn this off to go offline. You keep your service area and stop
              receiving new notifications.
            </span>
          </label>

          {saveError && (
            <p className="mt-4 rounded-lg border border-red-500/20 bg-red-500/[0.08] px-3.5 py-2.5 text-[12.5px] text-red-400">
              {saveError}
            </p>
          )}
          {saved && !saveError && (
            <p className="mt-4 rounded-lg border border-[#34D399]/20 bg-[#34D399]/[0.08] px-3.5 py-2.5 text-[12.5px] text-[#34D399]">
              Settings saved.
            </p>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={saving || place == null}
            className="mt-6 rounded-xl bg-[#34D399] px-5 py-3 text-[14px] font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </section>
      </div>
    </div>
  );
}
