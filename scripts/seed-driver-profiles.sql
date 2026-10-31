-- Seeds driver_profiles for the existing driver accounts, so the hire fan-out
-- has service areas to match against after onboarding is introduced.
--
-- Run:  docker exec -i car-rental-db psql -U postgres -d car_rental < scripts/seed-driver-profiles.sql
--
-- Deliberately spread across cities rather than all in one place: the whole
-- point of the feature is that a driver only sees orders near them, and seeding
-- everyone into a single city would make the fan-out look correct while hiding
-- the exact bug it fixes.
--
-- Idempotent: re-running updates the profiles in place rather than duplicating
-- them (driver_id is the primary key).
--
-- `onboarded_via = 'seed'` marks these as provisioned by hand, so they are
-- distinguishable in support from drivers who filled in the form themselves.

-- Imran: New York, wide radius. The showroom's sample route is Times Sq → JFK,
-- so this driver covers the existing demo data.
INSERT INTO driver_profiles (
  driver_id, home_label, home_latitude, home_longitude,
  service_radius_km, is_available, onboarded_via
)
SELECT user_id, 'New York, USA', 40.7128, -74.0060, 60, TRUE, 'seed'
FROM users WHERE email = 'imran.driver@example.com' AND role = 'driver'
ON CONFLICT (driver_id) DO UPDATE SET
  home_label = EXCLUDED.home_label,
  home_latitude = EXCLUDED.home_latitude,
  home_longitude = EXCLUDED.home_longitude,
  service_radius_km = EXCLUDED.service_radius_km,
  is_available = EXCLUDED.is_available;

-- Sana: New York, tight radius. Second driver in the same city is what makes
-- "two drivers can accept the same order" testable, and the different radius
-- proves the radius is actually consulted per-driver.
INSERT INTO driver_profiles (
  driver_id, home_label, home_latitude, home_longitude,
  service_radius_km, is_available, onboarded_via
)
SELECT user_id, 'New York, USA', 40.7128, -74.0060, 15, TRUE, 'seed'
FROM users WHERE email = 'sana.driver@example.com' AND role = 'driver'
ON CONFLICT (driver_id) DO UPDATE SET
  home_label = EXCLUDED.home_label,
  home_latitude = EXCLUDED.home_latitude,
  home_longitude = EXCLUDED.home_longitude,
  service_radius_km = EXCLUDED.service_radius_km,
  is_available = EXCLUDED.is_available;

-- Bilal: Karachi. Half a world away from the demo route — this is the row that
-- makes the cross-country bug observable. Before service areas he was notified
-- about New York orders; now he must never be.
INSERT INTO driver_profiles (
  driver_id, home_label, home_latitude, home_longitude,
  service_radius_km, is_available, onboarded_via
)
SELECT user_id, 'Karachi, Pakistan', 24.8547, 67.0207, 30, TRUE, 'seed'
FROM users WHERE email = 'bilal.driver@example.com' AND role = 'driver'
ON CONFLICT (driver_id) DO UPDATE SET
  home_label = EXCLUDED.home_label,
  home_latitude = EXCLUDED.home_latitude,
  home_longitude = EXCLUDED.home_longitude,
  service_radius_km = EXCLUDED.service_radius_km,
  is_available = EXCLUDED.is_available;

-- Hammad and Jabadaba are left WITHOUT a profile on purpose: they stand in for
-- drivers who registered but never onboarded, and must receive nothing at all.
-- The verification harness asserts on exactly this.
