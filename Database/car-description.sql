-- Adds an optional description column to cars for rich showroom listings
-- and bulk uploads. Safe to run multiple times.

ALTER TABLE cars
  ADD COLUMN IF NOT EXISTS description TEXT;
