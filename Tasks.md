# AutoLink Hackathon / Exhibition Feature Plan

Instructions for the AI implementing this: work through the phases in order. One feature = one commit, with the commit message given. Before starting each feature, read the files named in "Reuse" so you follow the existing patterns. After each feature run `pnpm exec tsc --noEmit` and `pnpm build`, and do not move on if either fails.

## Ground rules (apply to every feature)

- Stack: Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4, PostgreSQL via `pg` with raw SQL (no ORM), Socket.IO for realtime, React Three Fiber for 3D, Leaflet/MapLibre for maps, Cloudinary for images, Stripe for payments.
- Follow the pattern of the hire routes: authenticate from the session cookie, check ownership, compute anything price-related on the server, and never trust ids or amounts sent by the client.
- Never `SELECT *` from `users`. Never return `password_hash`.
- Schema changes go in a new idempotent file under `Database/` (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`), in the style of `Database/hire.sql`. Do not edit the old schema files.
- No `any`, no new lint errors, no `console.log` of user data.
- Every feature must work in a "demo mode" (see each feature) so it can be shown indoors without real GPS, real payments, or a live AI key failing.

---

## Phase 0: Make it demo-safe (do this first, nothing else matters until it is done)

**0.1 Fix the build** — commit: `fix: stripe webhook build error`
- Implement `updateRentalStatus` in `lib/api/rentals` (or inline the UPDATE in the webhook).
- Add a `stripe_payment_intent_id` column to `rentals` via a new `Database/` migration, or stop writing it.
- The webhook should set the status to `paid` when payment succeeds, not `confirmed`.
- Verify the Stripe webhook signature.
- Fix the Stripe API version mismatch.
- Done when: `pnpm build` passes.

**0.2 Clear the TypeScript errors** — commit: `fix: resolve typescript errors`
- Fix the remaining items: AdminLayout/dashboard missing props, ChatClient types, string arithmetic in `purchase/page.tsx`, string-to-number in `specialist/page.tsx`, `SocketData` conflict in `server/socket.ts`.
- Remove the stray leading space before `import dotenv` in `server/socket.ts`.
- Done when: `pnpm exec tsc --noEmit` reports 0 errors.

**0.3 Lock down the legacy API routes** — commit: `security: authenticate legacy routes and stop leaking hashes`
- `/api/users`, `/api/customers`, `/api/owners`: require a session, return only safe columns (id, name, role, avatar), never `password_hash`, and only return the caller's own row unless the caller is an admin.
- `/api/cars` POST and `/api/cars/[id]` PUT: derive `owner_id` from the session; never accept `owner_id` or `status` from the body; check the caller owns the car on update.
- `/api/rentals` POST: derive `customer_id` from the session; compute `base_price`, `distance_charge`, `service_fee`, `total_amount` on the server and ignore any price fields in the body.
- `/api/sales` and `/api/payment`: use the session user, ignore the `owner_id` query param.
- Remove debug `console.log` calls in `/api/rentals/[id]/checkout-session`.
- Done when: calling each of these routes without a session returns 401, and calling them with another user's id returns 403 or ignores the id.

**0.4 Demo data and demo logins** — commit: `feat: demo seed data and quick login`
- Add `scripts/seed-demo.mts` that is idempotent: about 15 cars (varied types, with Cloudinary or local images), 3 owners, 4 drivers, 5 customers, past rentals, ratings, and a few active trips.
- Add a "Demo mode" panel on the login page (only when `NEXT_PUBLIC_DEMO_MODE=true`) with one-click login buttons for customer, owner, driver.
- Done when: a fresh database plus the seed script gives a fully populated app.

**0.5 One current schema** — commit: `chore: unified schema provisioning`
- Create `Database/full-setup.sql` (or a small ordered migrations folder plus a `scripts/migrate.mts` runner) that creates all tables, including hire, carpool, driver profiles, and all new tables below.
- Fix `UNIQUE(email)` to `UNIQUE(email, role)` and allow the `driver` role.
- Update the README so setup is: create database, run the migrate script, run the seed script.

---

## Phase 1: The four headline features (the demo story)

Story for judges: *find a car by talking, track it live, stay safe, settle damage disputes without arguments.*

### Feature 1: AI Car Assistant — commit: `feat: ai car assistant`

**Goal:** The user types or speaks a request such as "family car for 5 people to Murree this weekend under 15k a day", and the app shows matching cars with a fare estimate and a "Book" button.

**Libraries**
- Chat UI: `@assistant-ui/react` (plus the AI SDK integration package its docs name for the installed version).
- Model access: OpenRouter through the Vercel AI SDK (`ai`, `@openrouter/ai-sdk-provider`, `zod`). assistant-ui's docs also describe routing through an OpenAI-compatible gateway with `createOpenAI` and a custom base URL; either works, pick the one that matches the installed assistant-ui version.
- IMPORTANT: assistant-ui's tool API is being migrated (newer docs use a toolkit style with `"use generative"` and `defineToolkit`, replacing `makeAssistantTool` / `makeAssistantToolUI`). Read the CURRENT assistant-ui docs for the installed version before writing code, and do not copy older snippets from memory. Also confirm the installed versions work with React 19 and Next 16 before building on them.

**Server**
- New route `POST /api/chat` using AI SDK `streamText` with the OpenRouter model, streaming the response to assistant-ui. Auth is optional for searching public cars; the `getTripStatus` tool below requires a session.
- Env vars: `OPENROUTER_API_KEY` (server only, never exposed to the client), `OPENROUTER_MODEL` (primary model), `OPENROUTER_FALLBACK_MODEL` (used if the primary errors). Choose models that support tool calling reliably; do not use free-tier models for the demo because they are often rate limited. Send the `HTTP-Referer` and `X-Title` headers OpenRouter recommends.
- Tool `searchCars` (zod schema): `seats_min`, `max_price_per_day`, `car_type`, `transmission`, `fuel`, `start_date`, `end_date`, `destination`, `with_driver`. Its server-side `execute` runs a parameterized SQL query (the model only fills in filters; it never writes SQL), ranks results, and attaches a fare estimate to each car from the existing shared fare module in `lib/hire/`. The model never computes prices.
- Tool `getTripStatus` (only available when a session exists): returns the signed-in user's active trip with ETA, driver name, and current location, read from the live tracking data of Feature 2. It checks the order belongs to the session user. Build this once Feature 2 exists; until then leave it out.
- System prompt: short, friendly, tells the model to always use `searchCars` for car requests, to ask one clarifying question if dates or passenger count are missing and the request is too vague, to answer in the user's language (English or Urdu), and to never invent cars or prices.
- Keep the last 6 messages for context so follow-ups work ("make it cheaper", "any automatic ones?"). Rate limit to 20 requests per minute per IP or session. Cap output tokens.
- **Demo mode fallback:** if there is no key, or both models fail, `/api/chat` should fall back to a simple keyword/regex parser for seats, price, and car type, run the same `searchCars` logic directly, and return the result in the same streaming format so the UI does not change.

**UI**
- A floating "Ask AutoLink" button on every public page that opens a panel containing the assistant-ui thread, styled to match the app (reuse the existing chat styling and Tailwind tokens).
- Tool UI for `searchCars`: renders results as compact car cards inside the thread (image, name, seats, price per day, fare estimate for the requested dates, a "Book" button linking to the car's showroom page). Show a skeleton card while the tool runs and a friendly message on an empty result or an error.
- Tool UI for `getTripStatus`: a small card with ETA, driver name, and a "Track live" button linking to `/trips/[orderId]`.
- Optional: a microphone button using the browser Web Speech API, with `lang` set to `en-US` or `ur-PK`.

**Reuse:** existing cars API/query code, `lib/hire/` fare module, existing chat styling.

**Acceptance:** typing three different example requests returns sensible, different car lists rendered as cards; follow-ups like "make it cheaper" refine the previous search; invalid or empty input returns a friendly message; with the API key removed the fallback still returns cars; the API key never appears in client bundles or network responses.

### Feature 2: Live trip tracking — commit: `feat: live trip tracking`

**Goal:** Customer sees the driver's car moving on a map in real time with an ETA; the driver's phone shares its location.

**Schema** (`Database/tracking.sql`)
- `trip_locations(id, order_id, driver_id, lat, lng, speed, heading, recorded_at)` with an index on `(order_id, recorded_at DESC)`.
- Optionally `last_lat`, `last_lng`, `last_seen_at` on the active trip/order row for fast reads.

**Server**
- Add Socket.IO events in `server/socket.ts`: driver emits `trip:location`; server verifies the socket's user is the assigned driver for that order, throttles to 1 update per second, saves to the DB every 5 seconds (not every update), and broadcasts `trip:location` to the room `trip:{orderId}`. Only the customer, the assigned driver, and the owner may join that room (check in the DB on join).
- ETA: compute from remaining distance to destination using the existing geo helpers in `lib/hire/` (straight-line distance divided by an assumed average speed is fine).

**UI**
- Customer page `/trips/[orderId]`: map with a car marker that moves smoothly (interpolate between updates), a route line, pickup/drop markers, ETA, driver name and rating, and a call button.
- Driver dashboard: "Start trip" toggles `navigator.geolocation.watchPosition` and emits updates; "End trip" stops them.
- **Demo mode:** a "Simulate driving" button on the driver side that moves the marker along a predefined route polyline (an array of lat/lng points, one step per second), so the live demo needs no real GPS.

**Reuse:** `server/socket.ts`, existing Leaflet/MapLibre map components, `lib/hire/` geo functions.

**Acceptance:** with two browser windows (customer and driver), simulated driving moves the marker on the customer's screen with no page reload; an unrelated user cannot join the room.

### Feature 3: 3D damage report — commit: `feat: 3d damage report`

**Goal:** At pickup and at return, the owner and renter mark dents and scratches on the 3D car, attach photos, and both confirm. The result is a shareable report that settles disputes.

**Schema** (`Database/damage.sql`)
- `inspections(id, rental_id, kind CHECK (kind IN ('pickup','return')), created_by, owner_confirmed_at, renter_confirmed_at, notes, created_at)`.
- `damage_marks(id, inspection_id, x, y, z, severity CHECK (severity IN ('minor','moderate','severe')), description, photo_url, created_at)`.

**Server**
- `POST /api/rentals/[id]/inspections`, `POST /api/inspections/[id]/marks`, `POST /api/inspections/[id]/confirm`, `GET /api/rentals/[id]/inspections`.
- Only the rental's customer and the car's owner may read or write. Confirmation sets the timestamp for the caller's own role only.
- Photos upload through the existing Cloudinary flow.
- A return inspection should highlight marks that did not exist at pickup (compare the two sets by position distance threshold).

**UI**
- In the existing 3D inspector: click a point on the model to drop a pin (use the raycaster hit point), choose severity, add a note and photo. Pins render as colored spheres (yellow, orange, red).
- A "Compare pickup vs return" view that shows new damage in red.
- "Download report" produces a PDF (can be a print-styled page using the browser's print to PDF).

**Reuse:** the existing 3D car inspector components and the Cloudinary upload helper.

**Acceptance:** two users can mark and confirm on the same rental; new return damage is clearly visible; unauthorized users get 403.

### Feature 4: Safety and trust (SOS plus ratings) — commit: `feat: sos button and ratings`

**Schema** (`Database/safety.sql`)
- `emergency_contacts(id, user_id, name, phone)`.
- `sos_events(id, user_id, order_id, lat, lng, created_at, resolved_at)`.
- `ratings(id, rental_or_order_id, rater_id, ratee_id, stars CHECK (stars BETWEEN 1 AND 5), comment, created_at)` with a unique constraint so each party rates once per trip.

**Server**
- `POST /api/sos`: authenticated; stores the event with the last known location and emits `sos:alert` over Socket.IO to the trip room and to the user's trusted contact view.
- Ratings endpoints with checks that the rater was actually part of the completed trip.

**UI**
- A red SOS button on the live trip page. On press: confirm dialog, then send. The contact sees a shareable "live location" link (`/share/[token]`) that works without login and expires when the trip ends.
- After a completed trip, a rating modal; driver and car cards show average rating and trip count.
- A "Verified" badge shown after the user uploads an ID/licence image (simulate the verification with an admin or owner approve button in demo mode).

**Acceptance:** SOS creates a record and a visible alert; share links expire; a user cannot rate a trip they were not on, or rate twice.

---

## Phase 2: Impressive extras (only after Phase 1 works end to end)

### Feature 5: Dynamic pricing and demand heatmap — commit: `feat: dynamic pricing and demand map`
- Add a pure function `getPriceMultiplier(date, demandScore)` in a shared module (weekend +15%, holiday dates +25%, high demand +10%, low demand −10%). Apply it only in server-side fare calculation and show the reason on the booking page ("Weekend pricing +15%").
- Owner dashboard: a map heatmap of recent booking/search locations (grid the coordinates into cells and count) plus a suggested price per car.
- Acceptance: the same car shows a different server-calculated price on a weekend versus a weekday, and the client cannot override it.

### Feature 6: Carpool matching and savings — commit: `feat: carpool route matching`
- Match riders whose pickup/drop points lie within a distance threshold of the driver's route and whose times overlap; show "3 people going your way, save 60%".
- Show a running "CO₂ saved" counter (assumed kg per km avoided) on the carpool page and the home page.
- Acceptance: creating a driver route and two overlapping rider requests shows both as matches; non-overlapping ones do not appear.

### Feature 7: Owner earnings and AI insights — commit: `feat: owner insights dashboard`
- Charts: monthly income, utilisation percentage per car, top-performing cars.
- Insight cards generated from rules first (idle weekdays, cars below average utilisation, price above or below the local average), with an optional LLM call to phrase them nicely. Rules must work with no LLM key.
- Acceptance: with the seed data the dashboard shows non-empty charts and at least two insights.

---

## Phase 3: Polish for the exhibition (a day before the event)

- **3.1 Urdu/English toggle** for the main flows (landing, search, booking, trip page). Commit: `feat: urdu english toggle`.
- **3.2 QR check-in/check-out:** the owner scans the renter's rental QR to start or end a rental, which also opens the inspection. Commit: `feat: qr rental check-in`.
- **3.3 PWA** manifest and service worker so it can be installed on a phone. Commit: `feat: pwa support`.
- **3.4 Landing page:** a one-screen hero with the 3D car, a live counter (trips, CO₂ saved), and a "Try the demo" button that goes to the demo login panel.
- **3.5 Cleanup:** remove or properly wire the unused Supabase code, delete leftover debug logs, split the largest UI files if time allows, add a `pnpm test` script that runs `scripts/verify-hire.mts` plus a new verification script for each Phase 1 feature, and add a basic CI workflow.

---

## Final checklist before the event

- [ ] `pnpm build` and `pnpm exec tsc --noEmit` pass
- [ ] Fresh database, migrate script, seed script gives a working app
- [ ] All three demo logins work
- [ ] Simulated driving works with two windows open
- [ ] AI assistant works with and without an OpenRouter key, and the fallback model kicks in when the primary fails
- [ ] OpenRouter account has enough credit for the event, and the chosen model was tested with tool calling the day before
- [ ] Stripe is in test mode and the test card flow completes
- [ ] A backup screen recording of the whole flow exists
- [ ] A 3-minute demo script is written: problem, search by talking, book, live track, SOS, damage report, dashboard