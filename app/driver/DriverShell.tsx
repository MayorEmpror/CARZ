'use client';

import { useState, type ReactNode } from 'react';
import { Settings, LayoutDashboard } from 'lucide-react';
import Sidebar from '@/components/DashboardSideBar';
import { useLogout } from '@/lib/useLogout';
import type { NavItem } from '@/lib/types';
import DriverSettings from './DriverSettings';
import type { DriverProfile } from '@/lib/types';

/**
 * ─────────────────────────────────────────────────────────────────────────
 * DRIVER SHELL  (/driver)
 * ─────────────────────────────────────────────────────────────────────────
 * The chrome around everything a driver sees: navigation on the left, the
 * active screen on the right.
 *
 * Built on the SAME shared Sidebar component the customer and owner panels use
 * (components/DashboardSideBar), not a bespoke one. That component already
 * provides the nav list, the settings button, the logout button and the user
 * block, so a driver-specific sidebar would be a second copy of all of it —
 * and would drift the first time the shared one was restyled.
 *
 * The two screens are "Requests" (the dashboard) and "Settings" (edit the
 * service area). Settings is a real screen rather than a dead link because
 * /settings — the target the other panels point at — is an empty stub that
 * renders null (app/settings/page.tsx). Pointing drivers there would look
 * broken on arrival.
 *
 * Sidebar layout note: the component is a fixed-width column that expects a
 * flex row parent, matching ShowroomShell / DashboardLayout.
 * ─────────────────────────────────────────────────────────────────────────
 */

type DriverTab = 'requests' | 'settings';

const navItems: NavItem<DriverTab>[] = [
  { tab: 'requests', label: 'Ride requests', icon: LayoutDashboard },
  { tab: 'settings', label: 'Settings', icon: Settings },
];

export interface DriverShellProps {
  driverId: string;
  driverName: string;
  driverEmail: string;
  /** Present once onboarded; null while the onboarding form is showing. */
  profile: DriverProfile | null;
  /** Told when settings save a new profile, so the shell can stay in sync. */
  onProfileChange: (profile: DriverProfile) => void;
  /** The requests screen, already built by the caller. */
  children: ReactNode;
}

export default function DriverShell({
  driverName,
  driverEmail,
  profile,
  onProfileChange,
  children,
}: DriverShellProps) {
  const { logout, loggingOut } = useLogout();
  const [tab, setTab] = useState<DriverTab>('requests');

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar<DriverTab>
        activeTab={tab}
        setActiveTab={setTab}
        navItems={navItems}
        brandName="Driver Panel"
        // "Driver" rather than a role string: this panel is only reachable by
        // role='driver', so the badge would be a constant. It doubles as a
        // visible confirmation that the signed-in account is the driver one.
        brandSubtitle="Driver"
        sectionLabel="Menu"
        user={{ name: driverName, email: driverEmail }}
        // Settings is a nav item already, so the footer's duplicate Settings
        // button is hidden — two identically-labelled controls pointing at the
        // same place is just noise. Logout stays, since it's an action rather
        // than a place.
        showSettings={false}
        settingsLabel="Settings"
        onSettingsClick={() => setTab('settings')}
        onLogoutClick={() => void logout()}
        logoutLabel={loggingOut ? 'Logging out…' : 'Log out'}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-black">
        {tab === 'requests' ? (
          children
        ) : (
          <DriverSettings
            profile={profile}
            driverName={driverName}
            onSaved={onProfileChange}
            onBack={() => setTab('requests')}
          />
        )}
      </div>
    </div>
  );
}
