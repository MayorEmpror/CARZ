-- Migration: seat capacity for cars.
--
-- The car search (AI assistant) needs to filter by passenger count, but the
-- cars table only recorded body type. The default keeps existing rows valid;
-- the demo seed sets real values per car.
--
-- Idempotent: safe to run on every deploy/boot.

ALTER TABLE cars
  ADD COLUMN IF NOT EXISTS seats integer NOT NULL DEFAULT 5
  CHECK (seats BETWEEN 1 AND 12);