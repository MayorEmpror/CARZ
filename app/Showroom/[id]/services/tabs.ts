/**
 * Which side panel the showroom's right-hand rail shows, and the valid set.
 *
 * This lives in its own module rather than in service.tsx because that file is
 * `'use client'`, and a server component (page.tsx) cannot read a runtime VALUE
 * exported from a client module — it receives a client-reference proxy instead
 * of the real export. The first version of this put PANEL_TABS in service.tsx
 * and validated ?tab= against it from page.tsx, which compiled cleanly and then
 * failed at runtime with "PANEL_TABS.includes is not a function", 500-ing the
 * whole page.
 *
 * Types would have been fine either way (they are erased at compile time); only
 * the array is a runtime value. Hence a plain module with no 'use client'.
 *
 * Mirrors the ?tab= convention already used by /showroom (see app/showroom/
 * page.tsx), so both pages take a tab in the query string the same way.
 */
export type PanelTab = 'rental' | 'carpool' | 'hire';

export const PANEL_TABS: readonly PanelTab[] = ['rental', 'carpool', 'hire'];

export const DEFAULT_PANEL_TAB: PanelTab = 'rental';

/**
 * Narrow an arbitrary ?tab= string to a known tab, falling back to the default.
 *
 * A shared deep link will outlive the tabs it points at, so an unrecognised
 * value has to degrade to a usable page rather than render one with every panel
 * hidden.
 */
export function parsePanelTab(value: string | undefined): PanelTab {
  return PANEL_TABS.includes(value as PanelTab)
    ? (value as PanelTab)
    : DEFAULT_PANEL_TAB;
}
