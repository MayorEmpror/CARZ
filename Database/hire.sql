--
-- Driver hire ("Hire Driver" tab on /showroom, consumed at /driver)
--
-- This is a SEPARATE feature from carpooling (see carpool.sql). The two run in
-- opposite directions and were deliberately not merged:
--
--   carpooling  the CAR owner publishes a route and picks a passenger
--   hire       the CUSTOMER requests a ride and picks a driver
--
-- Merging them would mean one table whose meaning flips depending on who is
-- looking at it, and the accept flow differs: carpool accepts exactly one
-- applicant automatically, while hire collects competing driver offers and
-- lets the customer choose. Kept apart, each has one clear owner.
--
-- Flow implemented by app/driver/* and app/showroom/HirePanel.tsx:
--   1. A customer sets a destination on the map, sees a quoted fare, and
--      publishes the order (hire_orders). A notification row is written for
--      every user with role='driver'.
--   2. Drivers see those notifications on /driver, open one to see the route
--      drawn on a map and the quoted fare, and accept or decline. Accepting
--      records a hire_offer row (several drivers may respond to one order).
--   3. The customer picks one of the drivers who accepted; the others are
--      rejected in the same transaction.
--

CREATE TABLE IF NOT EXISTS hire_orders (
    order_id             SERIAL PRIMARY KEY,

    -- Who requested the ride. Deliberately NOT the car's owner: in this flow
    -- the customer is a passenger looking for a driver, which is the opposite
    -- of the carpool flow where the owner is the host.
    customer_id          INT NOT NULL
                         REFERENCES users(user_id) ON DELETE CASCADE,

    -- Pickup and drop-off, as real geocoded coordinates. Labels are stored
    -- alongside because a driver needs to read an address, not coordinates.
    pickup_label         TEXT NOT NULL,
    pickup_latitude      NUMERIC(9,6) NOT NULL,
    pickup_longitude     NUMERIC(9,6) NOT NULL,

    dropoff_label        TEXT NOT NULL,
    dropoff_latitude     NUMERIC(9,6) NOT NULL,
    dropoff_longitude    NUMERIC(9,6) NOT NULL,

    depart_at            TIMESTAMP NOT NULL,

    -- Route metrics from OSRM, snapshotted at publish time. Stored rather than
    -- recomputed per view so the fare a driver accepts is the same number the
    -- customer was quoted, even if the routing service later disagrees.
    distance_km          NUMERIC(8,2) NOT NULL CHECK (distance_km > 0),
    duration_min         INT NOT NULL CHECK (duration_min > 0),

    -- The quoted fare, broken out so the UI can show how it was reached.
    -- base_fare + distance_charge + service_fee = total_fare, enforced by the
    -- CHECK below so a rounding bug can't quietly misprice an order.
    base_fare            NUMERIC(10,2) NOT NULL CHECK (base_fare >= 0),
    distance_charge      NUMERIC(10,2) NOT NULL CHECK (distance_charge >= 0),
    service_fee          NUMERIC(10,2) NOT NULL CHECK (service_fee >= 0),
    total_fare           NUMERIC(10,2) NOT NULL CHECK (total_fare >= 0),

    notes                TEXT,

    status               VARCHAR(20) NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'assigned', 'cancelled', 'completed')),

    -- The driver the customer chose. NULL until they pick one, and the FK is
    -- ON DELETE SET NULL so deleting a driver account doesn't delete the
    -- customer's order history along with it.
    assigned_driver_id   INT REFERENCES users(user_id) ON DELETE SET NULL,
    assigned_at          TIMESTAMP,

    created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- An order must travel somewhere: rejecting pickup == dropoff here means
    -- the map and the fare calculation never see a zero-length route.
    CHECK (NOT (
        pickup_latitude  = dropoff_latitude
        AND pickup_longitude = dropoff_longitude
    )),

    -- The fare breakdown must actually add up. Written as
    -- ABS(a+b+c-t) < 0.01 because NUMERIC addition is exact to the declared
    -- scale but the inputs have been through a round() in application code.
    CHECK (ABS(base_fare + distance_charge + service_fee - total_fare) < 0.01)
);

CREATE INDEX IF NOT EXISTS hire_orders_customer_idx ON hire_orders (customer_id);
CREATE INDEX IF NOT EXISTS hire_orders_driver_idx   ON hire_orders (assigned_driver_id);
-- Drives "orders awaiting a driver", which is what the notification fan-out
-- and the driver dashboard's open list both read. Partial so the index stays
-- small once orders start completing.
CREATE INDEX IF NOT EXISTS hire_orders_pending_idx
    ON hire_orders (created_at DESC)
    WHERE status = 'pending';


CREATE TABLE IF NOT EXISTS hire_offers (
    offer_id         SERIAL PRIMARY KEY,

    order_id         INT NOT NULL
                     REFERENCES hire_orders(order_id) ON DELETE CASCADE,

    -- The driver who responded. The API restricts this to role='driver';
    -- a CHECK can't, because `role` lives on users rather than here.
    driver_id        INT NOT NULL
                     REFERENCES users(user_id) ON DELETE CASCADE,

    status           VARCHAR(20) NOT NULL DEFAULT 'accepted'
                     CHECK (status IN ('accepted', 'rejected', 'withdrawn')),

    created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_at       TIMESTAMP,

    -- One response per driver per order. Without this a driver double-tapping
    -- Accept, or reloading mid-request, would appear twice in the customer's
    -- list of offers to choose from.
    UNIQUE (order_id, driver_id)
);

CREATE INDEX IF NOT EXISTS hire_offers_order_idx   ON hire_offers (order_id);
CREATE INDEX IF NOT EXISTS hire_offers_driver_idx ON hire_offers (driver_id);

-- The core invariant: at most ONE driver is assigned per order.
--
-- Note there is deliberately NO unique index over hire_offers(order_id) WHERE
-- status = 'accepted'. Several drivers accepting the same order concurrently is
-- the expected behaviour of this flow — they are competing offers that the
-- customer then chooses between — so such an index would make the feature
-- impossible: the second driver's accept would fail on the index rather than
-- being recorded as a rival offer.
--
-- The single-driver rule lives on hire_orders instead, in the column itself:
-- assigned_driver_id is one column, and the assign handler runs
--   UPDATE hire_orders SET assigned_driver_id = $1 ... WHERE assigned_driver_id IS NULL
-- so two simultaneous "pick this driver" requests cannot both commit — the
-- second matches no rows and the handler reports the order as already taken.
CREATE INDEX IF NOT EXISTS hire_offers_accepted_per_order_idx
    ON hire_offers (order_id)
    WHERE status = 'accepted';


CREATE TABLE IF NOT EXISTS driver_notifications (
    notification_id  SERIAL PRIMARY KEY,

    -- The driver being notified. Intentionally not a fan-out to every driver
    -- on read: a row per driver per order means "unread for me" is a single
    -- indexed lookup, and it survives a server restart (unlike an in-memory
    -- or SSE-only scheme).
    driver_id        INT NOT NULL
                     REFERENCES users(user_id) ON DELETE CASCADE,

    -- The order this is about. ON DELETE CASCADE so removing an order doesn't
    -- leave a notification pointing at a row that no longer exists.
    order_id         INT NOT NULL
                     REFERENCES hire_orders(order_id) ON DELETE CASCADE,

    title            TEXT NOT NULL,
    body             TEXT NOT NULL,

    -- NULL until the driver opens it. This is the unread marker the dashboard
    -- badge counts.
    read_at          TIMESTAMP,

    created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS driver_notifications_driver_idx
    ON driver_notifications (driver_id, created_at DESC);
-- Partial: the dashboard only ever asks for unread ones, and this keeps the
-- badge count query off the growing read history.
CREATE INDEX IF NOT EXISTS driver_notifications_unread_idx
    ON driver_notifications (driver_id)
    WHERE read_at IS NULL;
-- One notification per driver per order, so re-publishing the same order
-- (or a retried fan-out) can't duplicate a driver's inbox.
CREATE UNIQUE INDEX IF NOT EXISTS driver_notifications_once_per_order
    ON driver_notifications (driver_id, order_id);