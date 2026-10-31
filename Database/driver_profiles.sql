--
-- Driver onboarding / service areas
--
-- Before this table, the hire fan-out (see app/api/hire/orders/route.ts) notified
-- EVERY user with role='driver' about EVERY order. With five drivers spread over
-- different cities that is five pointless notifications per order, and it is the
-- "orders from all cities, all countries" problem: a driver in Karachi was being
-- told about a trip in London.
--
-- This table is what makes a driver reachable. A driver only receives
-- notifications for orders whose PICKUP falls inside their service area, so
-- onboarding is not paperwork — it is the thing that makes a driver appear in
-- the fan-out at all.
--
-- Design notes:
--
--   * One row per driver (driver_id is the PK), so this is a 1:1 extension of
--     users rather than a separate table with its own identity. A driver's
--     profile cannot exist without an account: the FK enforces it.
--
--   * A driver with NO row here is not onboarded and receives nothing. That is
--     deliberate — it makes "onboard" a real gate rather than a default that
--     silently grants global reach to every new signup.
--
--   * The service area is a home point plus a radius rather than a list of
--     country/city names. Names are ambiguous ("Springfield" exists in most
--     countries) and would need a lookup table to stay consistent; a geocoded
--     point plus a radius in km is exact, needs no joins, and is one comparison
--     in the fan-out. The human-readable label is stored alongside for display.
--

CREATE TABLE IF NOT EXISTS driver_profiles (
    -- The driver. ON DELETE CASCADE so deleting an account takes its profile
    -- with it — otherwise a deleted driver would linger in the fan-out.
    driver_id           INT PRIMARY KEY
                        REFERENCES users(user_id) ON DELETE CASCADE,

    -- Home base: where the driver is centred. Geocoded coordinates rather than a
    -- city name, because the fan-out compares them numerically against the
    -- order's pickup point.
    home_label          TEXT NOT NULL,
    home_latitude       NUMERIC(9,6) NOT NULL,
    home_longitude      NUMERIC(9,6) NOT NULL,

    -- How far from home the driver will travel, in km. Bounded at 500 because a
    -- "service area" larger than that is not a service area; without the ceiling
    -- a single driver could opt into every order on the platform and quietly
    -- defeat the point of the feature.
    service_radius_km   NUMERIC(6,1) NOT NULL DEFAULT 25.0
                        CHECK (service_radius_km > 0 AND service_radius_km <= 500),

    -- Whether the driver is currently taking work. Separate from having a
    -- profile at all: a driver keeps their service area across sessions but
    -- needs to go offline without deleting it.
    is_available        BOOLEAN NOT NULL DEFAULT TRUE,

    -- Provenance, for support ("who set this radius, and when?"). onboarding
    -- distinguishes a self-served value from one an admin edited later.
    onboarded_via       VARCHAR(20) NOT NULL DEFAULT 'self_serve'
                        CHECK (onboarded_via IN ('self_serve', 'admin', 'seed')),

    created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- Latitude/longitude are checked here as well as in the API. A profile with
    -- an out-of-range coordinate would make the haversine return NaN and silently
    -- match nothing, so the driver would onboard successfully and then never be
    -- notified again — a support ticket with no visible cause.
    CHECK (home_latitude BETWEEN -90 AND 90),
    CHECK (home_longitude BETWEEN -180 AND 180)
);

-- The one query the fan-out performs: "drivers whose area covers this pickup".
-- Kept as an explicit index rather than relying on a sequential scan, because
-- this runs inside the publish transaction and holds a row lock on the order.
CREATE INDEX IF NOT EXISTS driver_profiles_available_idx
    ON driver_profiles (is_available)
    WHERE is_available;
