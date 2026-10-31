import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/driver/geocode?q=<place>
 *
 * Turns a typed city name into coordinates for the onboarding form. Proxied
 * server-side rather than called from the browser for two reasons:
 *
 *   1. Nominatim's usage policy requires a descriptive User-Agent, and browsers
 *      do not let you set one. A browser-direct call from every driver signing up
 *      is the exact pattern that gets an app's IP rate-limited or blocked.
 *
 *   2. It keeps the geocoding call off the client entirely, so a driver can't
 *      point Nominatim at arbitrary URLs through this route.
 *
 * The label returned is trimmed to what a driver would recognise ("Karachi,
 * Pakistan") rather than the full administrative stack Nominatim returns by
 * default, which includes the county and neighbourhood and reads as noise in a
 * dropdown.
 */

interface NominatimResult {
  lat?: string;
  lon?: string;
  display_name?: string;
}

export async function GET(request: NextRequest) {
  try {
    const query = request.nextUrl.searchParams.get("q")?.trim();

    if (!query || query.length < 2) {
      return NextResponse.json({ error: "Enter a city name" }, { status: 400 });
    }

    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "json");
    url.searchParams.set("q", query);
    // Five so a driver can disambiguate between same-named towns, but not so many
    // that the dropdown becomes a wall of text.
    url.searchParams.set("limit", "5");
    // Pin the response language to English. Without this Nominatim localises to
    // the caller's locale, so searching "Karachi" from an Arabic or Urdu locale
    // returns "کراچی ڈویژن, پاکستان" — a string the driver then has to recognise
    // rather than match against what they typed. The app's UI is English
    // throughout, so the stored service-area label should be too (and it is what
    // support will read back).
    url.searchParams.set("accept-language", "en");

    // Required by Nominatim's usage policy: identify the app, not the browser.
    const response = await fetch(url, {
      headers: { "User-Agent": "AutoLink-CarRental/1.0 (driver onboarding)" },
      // Nominatim allows caching; a city name doesn't change, so re-geocoding
      // the same string on every keystroke would be wasteful and rude.
      next: { revalidate: 86400 },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: "Could not look that city up — try again" },
        { status: 502 }
      );
    }

    const results = (await response.json()) as NominatimResult[];

    const places = results
      .filter((r) => r.lat != null && r.lon != null && r.display_name)
      .map((r) => ({
        label: simplifyLabel(r.display_name!),
        latitude: Number(r.lat),
        longitude: Number(r.lon),
      }))
      // A malformed row (non-numeric lat) would reach Leaflet as NaN and blow up
      // deep in its internals, so it's dropped here rather than rendered.
      .filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));

    if (places.length === 0) {
      return NextResponse.json(
        { error: `We couldn't find "${query}"` },
        { status: 404 }
      );
    }

    return NextResponse.json({ places });
  } catch (error) {
    console.error("Geocode error:", error);
    return NextResponse.json(
      { error: "Could not look that city up — try again" },
      { status: 502 }
    );
  }
}

/**
 * Reduce a Nominatim display_name to "City, Country".
 *
 * Nominatim returns the full administrative hierarchy, e.g.
 * "Karachi, District of Karachi, Karachi Division, Sindh, Pakistan, 74200,
 * Pakistan". For a driver choosing where they work, the city and country are the
 * only parts that disambiguate it, so the rest is noise.
 *
 * Falls back to the original string when it has fewer than two comma-separated
 * parts, which is what a point-of-interest result looks like.
 */
function simplifyLabel(displayName: string): string {
  const parts = displayName.split(",").map((p) => p.trim());
  if (parts.length < 2) return displayName;

  const city = parts[0];
  const country = parts[parts.length - 1];

  // A trailing postal code is not a country ("Pakistan, 74200" → pick the first
  // non-numeric part instead).
  const countryPart = /^\d+$/.test(country) ? parts[parts.length - 2] : country;

  return countryPart ? `${city}, ${countryPart}` : city;
}
