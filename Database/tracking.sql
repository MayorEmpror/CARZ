-- Live trip tracking for assigned hire orders (Feature 2).
-- Safe to run multiple times (idempotent).

CREATE TABLE IF NOT EXISTS trip_locations (
    id          BIGSERIAL PRIMARY KEY,
    order_id    INT NOT NULL
                REFERENCES hire_orders(order_id) ON DELETE CASCADE,
    driver_id   INT NOT NULL
                REFERENCES users(user_id) ON DELETE CASCADE,
    lat         DOUBLE PRECISION NOT NULL,
    lng         DOUBLE PRECISION NOT NULL,
    speed       DOUBLE PRECISION,
    heading     DOUBLE PRECISION,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS trip_locations_order_recorded_idx
    ON trip_locations (order_id, recorded_at DESC);

ALTER TABLE hire_orders
    ADD COLUMN IF NOT EXISTS last_lat     DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS last_lng     DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS started_at   TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
