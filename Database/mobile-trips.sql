-- Mobile app, trip notifications, push tokens, trip timeline, and rich live
-- tracking extensions for AutoLink. Safe to run multiple times (idempotent).

-- ---------------------------------------------------------------------------
-- 1. Unified trip & rental notification inbox (customers, drivers, owners)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trip_notifications (
    id          BIGSERIAL PRIMARY KEY,
    user_id     INT NOT NULL
                REFERENCES users(user_id) ON DELETE CASCADE,
    order_id    INT
                REFERENCES hire_orders(order_id) ON DELETE CASCADE,
    rental_id   INT
                REFERENCES rentals(rental_id) ON DELETE CASCADE,
    kind        VARCHAR(40) NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT NOT NULL,
    data        JSONB NOT NULL DEFAULT '{}'::jsonb,
    read_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS trip_notifications_user_created_idx
    ON trip_notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS trip_notifications_user_unread_idx
    ON trip_notifications (user_id)
    WHERE read_at IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Native / web push device tokens registered by Capacitor clients
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS device_push_tokens (
    id           BIGSERIAL PRIMARY KEY,
    user_id      INT NOT NULL
                 REFERENCES users(user_id) ON DELETE CASCADE,
    platform     VARCHAR(16) NOT NULL
                 CHECK (platform IN ('ios', 'android', 'web')),
    token        TEXT NOT NULL UNIQUE,
    device_label TEXT,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS device_push_tokens_user_idx
    ON device_push_tokens (user_id);

-- ---------------------------------------------------------------------------
-- 3. Trip lifecycle timeline events for live tracking & dispute history
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trip_events (
    id          BIGSERIAL PRIMARY KEY,
    order_id    INT NOT NULL
                REFERENCES hire_orders(order_id) ON DELETE CASCADE,
    actor_id    INT
                REFERENCES users(user_id) ON DELETE SET NULL,
    event_type  VARCHAR(40) NOT NULL,
    message     TEXT NOT NULL,
    metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS trip_events_order_created_idx
    ON trip_events (order_id, created_at ASC);

-- ---------------------------------------------------------------------------
-- 4. Rich trip tracking, vehicle link, share link, milestones & ratings
-- ---------------------------------------------------------------------------
ALTER TABLE hire_orders
    ADD COLUMN IF NOT EXISTS car_id                     INT REFERENCES cars(car_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS share_token                UUID UNIQUE,
    ADD COLUMN IF NOT EXISTS driver_nearby_notified_at  TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS driver_arrived_notified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS avg_speed_kmh              DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS max_speed_kmh              DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS distance_traveled_km       DOUBLE PRECISION NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS rating_stars               SMALLINT,
    ADD COLUMN IF NOT EXISTS rating_comment             TEXT,
    ADD COLUMN IF NOT EXISTS rated_at                   TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancel_reason              TEXT,
    ADD COLUMN IF NOT EXISTS cancelled_at               TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'hire_orders_rating_stars_check'
    ) THEN
        ALTER TABLE hire_orders
            ADD CONSTRAINT hire_orders_rating_stars_check
            CHECK (rating_stars IS NULL OR rating_stars BETWEEN 1 AND 5);
    END IF;
END $$;
