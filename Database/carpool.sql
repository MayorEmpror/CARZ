--
-- Carpooling
--
-- Flow implemented by app/showroom/[id]/services/CarpoolPanel.tsx:
--   1. The car's owner publishes a route (carpool_routes) for their car —
--      an origin, a destination, a departure time and how many seats are up
--      for grabs.
--   2. Drivers browse open routes and apply (carpool_applications).
--   3. The owner reviews applicants and accepts exactly one; accepting
--      atomically rejects every other pending application on that route so
--      the "one driver per route" rule can't be bypassed by two concurrent
--      accepts (see the partial unique index below plus the transaction in
--      app/api/carpool/applications/[id]/route.ts).
--

CREATE TABLE IF NOT EXISTS carpool_routes (
    route_id              SERIAL PRIMARY KEY,

    -- The car being shared. ON DELETE CASCADE so removing a car from the
    -- showroom doesn't leave orphan routes with a dangling car_id.
    car_id                INT NOT NULL
                          REFERENCES cars(car_id) ON DELETE CASCADE,

    -- The owner who published it. Kept denormalised next to car_id rather
    -- than read through cars.owner_id so that "routes I published" stays a
    -- single indexed lookup, and so we can enforce that only the car's real
    -- owner publishes/accepts (see the API route's ownership check).
    owner_id              INT NOT NULL
                          REFERENCES users(user_id) ON DELETE CASCADE,

    origin_label          TEXT NOT NULL,
    origin_latitude       NUMERIC(9,6) NOT NULL,
    origin_longitude      NUMERIC(9,6) NOT NULL,

    destination_label     TEXT NOT NULL,
    destination_latitude  NUMERIC(9,6) NOT NULL,
    destination_longitude NUMERIC(9,6) NOT NULL,

    depart_at             TIMESTAMP NOT NULL,

    -- Seats offered in total, and how many are still unclaimed. Seats are
    -- counted down as applications are accepted so the UI can show
    -- "2 of 4 seats filled" without a second query.
    seats_total           INT NOT NULL CHECK (seats_total BETWEEN 1 AND 8),
    seats_taken           INT NOT NULL DEFAULT 0
                          CHECK (seats_taken >= 0 AND seats_taken <= seats_total),

    -- Cost per seat, in the same currency as rentals.total_amount.
    price_per_seat        NUMERIC(10,2) NOT NULL CHECK (price_per_seat >= 0),

    notes                 TEXT,

    status                VARCHAR(20) NOT NULL DEFAULT 'open'
                          CHECK (status IN ('open', 'closed', 'cancelled')),

    created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- A route must actually travel somewhere: rejecting origin == destination
    -- here means the map and the distance calculation never see a zero-length
    -- route, which would otherwise render as a degenerate polyline.
    CHECK (NOT (
        origin_latitude  = destination_latitude
        AND origin_longitude = destination_longitude
    ))
);

CREATE INDEX IF NOT EXISTS carpool_routes_car_idx    ON carpool_routes (car_id);
CREATE INDEX IF NOT EXISTS carpool_routes_owner_idx  ON carpool_routes (owner_id);
-- Drives the "open routes a driver can browse" query — partial so the index
-- stays small as historical routes accumulate.
CREATE INDEX IF NOT EXISTS carpool_routes_open_idx
    ON carpool_routes (depart_at)
    WHERE status = 'open';


CREATE TABLE IF NOT EXISTS carpool_applications (
    application_id    SERIAL PRIMARY KEY,

    route_id          INT NOT NULL
                      REFERENCES carpool_routes(route_id) ON DELETE CASCADE,

    -- The applicant. Must be a real user; the API layer additionally rejects
    -- applications from the route's own owner (you can't ride in your own car)
    -- and from the car's owner when they are the host.
    driver_id         INT NOT NULL
                      REFERENCES users(user_id) ON DELETE CASCADE,

    -- How many seats this driver wants. Checked against the route's remaining
    -- seats in the API, because a CHECK can't reference another table.
    seats             INT NOT NULL DEFAULT 1 CHECK (seats BETWEEN 1 AND 8),

    message           TEXT,

    status            VARCHAR(20) NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn')),

    created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_at        TIMESTAMP,

    -- One application per driver per route. Without this a driver could
    -- apply repeatedly and, on a page that lists applicants, appear several
    -- times over.
    UNIQUE (route_id, driver_id)
);

CREATE INDEX IF NOT EXISTS carpool_applications_route_idx  ON carpool_applications (route_id);
CREATE INDEX IF NOT EXISTS carpool_applications_driver_idx ON carpool_applications (driver_id);

-- The core invariant: at most ONE accepted application per route.
--
-- This is enforced by the database rather than only by application logic, so
-- even two simultaneous accepts (double-clicked button, two tabs, or a
-- scripted request) cannot both commit — the second INSERT ... ON CONFLICT
-- fails on this index and rolls back. The API additionally wraps the accept
-- in a transaction with SELECT ... FOR UPDATE on the route row.
CREATE UNIQUE INDEX IF NOT EXISTS carpool_one_accepted_per_route
    ON carpool_applications (route_id)
    WHERE status = 'accepted';