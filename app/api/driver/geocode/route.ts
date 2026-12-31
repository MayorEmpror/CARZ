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

    let places: { label: string; fullLabel: string; latitude: number; longitude: number }[] = [];

    // Primary: Nominatim with an explicit User-Agent header.
    const response = await fetch(url, {
      headers: { "User-Agent": "AutoLink-CarRental/1.0 (driver onboarding)" },
      // Nominatim allows caching; a city name doesn't change, so re-geocoding
      // the same string on every keystroke would be wasteful and rude.
      next: { revalidate: 86400 },
    });

    if (response.ok) {
      const results = (await response.json()) as NominatimResult[];
      places = results
        .filter((r) => r.lat != null && r.lon != null && r.display_name)
        .map((r) => ({
          label: simplifyLabel(r.display_name!),
          fullLabel: r.display_name!,
          latitude: Number(r.lat),
          longitude: Number(r.lon),
        }))
        .filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
    } else {
      // Fallback: Photon (OSM-backed, cloud-friendly) when Nominatim returns 403/429.
      const photonUrl = new URL("https://photon.komoot.io/api/");
      photonUrl.searchParams.set("q", query);
      photonUrl.searchParams.set("limit", "5");
      photonUrl.searchParams.set("lang", "en");

      const photonRes = await fetch(photonUrl, {
        headers: { "User-Agent": "AutoLink-CarRental/1.0" },
        next: { revalidate: 86400 },
      });

      if (!photonRes.ok) {
        return NextResponse.json(
          { error: "Could not look that city up — try again" },
          { status: 502 }
        );
      }

      const photonData = (await photonRes.json()) as {
        features?: {
          geometry?: { coordinates?: [number, number] };
          properties?: { name?: string; city?: string; state?: string; country?: string };
        }[];
      };

      places = (photonData.features ?? [])
        .map((f) => {
          const coords = f.geometry?.coordinates;
          const props = f.properties ?? {};
          const parts = [props.name, props.city, props.state, props.country].filter(
            (v, idx, arr): v is string => Boolean(v) && arr.indexOf(v) === idx
          );
          const fullLabel = parts.join(", ") || query;
          const shortLabel = [props.name || props.city, props.country]
            .filter(Boolean)
            .join(", ") || fullLabel;
          return {
            label: shortLabel,
            fullLabel,
            latitude: Number(coords?.[1]),
            longitude: Number(coords?.[0]),
          };
        })
        .filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
    }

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
