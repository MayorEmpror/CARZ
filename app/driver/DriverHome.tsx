'use client';

import { useCallback, useEffect, useState } from 'react';
import { getDriverProfile } from '@/lib/api/hire';
import type { DriverProfile } from '@/lib/types';
import DriverDashboard from './DriverDashboard';
import DriverOnboarding from './DriverOnboarding';
import DriverShell from './DriverShell';

/**
 * The /driver screen — onboarding until a service area exists, dashboard after.
 *
 * This gate is the point of the whole service-area feature, so it lives in one
 * place rather than inside DriverDashboard: a driver who has not onboarded has
 * an EMPTY inbox by construction (the fan-out has no radius to match against),
 * and showing them an empty dashboard would look like a bug rather than the
 * first step of a flow.
 *
 * The profile is fetched client-side rather than passed down from the server
 * component because the same fetch has to be re-run after a save. Handing the
 * saved profile straight back through onComplete avoids a round trip and avoids
 * the window where the driver sees the dashboard before their profile exists.
 *
 * `loading` is separate from "no profile" because they render different things:
 * a spinner while the answer is unknown, an onboarding form once we know it's
 * null. Conflating them would flash the form at every driver on every refresh.
 */
export default function DriverHome({
  driverId,
  driverName,
  driverEmail,
}: {
  driverId: string;
  driverName: string;
  driverEmail: string;
}) {
  const [profile, setProfile] = useState<DriverProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    getDriverProfile()
      .then((result) => {
        if (cancelled) return;
        setProfile(result);
        setLoadError(null);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        // Left as loading=false with an error, so the driver sees what went
        // wrong instead of a permanent spinner. Without a profile we cannot know
        // whether to show onboarding or the dashboard, so guessing would be worse
        // than saying so.
        setLoadError(
          err.message || 'Could not load your driver account. Try again.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleComplete = useCallback((saved: DriverProfile) => {
    setProfile(saved);
  }, []);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    // Re-run the effect by remounting the fetch: simplest correct way to retry
    // without threading a manual trigger through the effect's dependency array.
    getDriverProfile()
      .then(setProfile)
      .catch((err: Error) =>
        setLoadError(err.message || 'Could not load your driver account.')
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black">
        <p className="text-[13px] text-[#6B6B6B]">Loading your driver account…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black px-6">
        <div className="max-w-md text-center">
          <p className="text-[14px] text-red-400">{loadError}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="mt-5 rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 text-[13px] font-semibold text-[#A3A3A3] transition-colors hover:bg-white/10"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  // No profile yet → onboard. `onComplete` swaps straight to the dashboard in
  // the same tab, so a driver never lands on an empty inbox after saving.
  //
  // Onboarding is deliberately NOT wrapped in DriverShell: it is a first-run
  // gate with its own full-screen layout, and a driver who hasn't onboarded has
  // no service area to edit, so a Settings tab containing an empty form would be
  // noise. The sidebar appears once there is a profile to show settings for.
  if (profile == null) {
    return (
      <DriverOnboarding driverName={driverName} onComplete={handleComplete} />
    );
  }

  return (
    <DriverShell
      driverId={driverId}
      driverName={driverName}
      driverEmail={driverEmail}
      profile={profile}
      onProfileChange={handleComplete}
    >
      <DriverDashboard driverId={driverId} driverName={driverName} />
    </DriverShell>
  );
}
