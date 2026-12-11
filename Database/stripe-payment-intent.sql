-- Migration: remember the Stripe Payment Intent on the rental.
--
-- The webhook is the only trusted payment signal. Storing the Payment Intent
-- id alongside the rental makes a later reconciliation/dispute possible
-- without re-parsing Stripe events, and gives ops a direct lookup.
--
-- Idempotent: safe to run on every deploy/boot.

ALTER TABLE rentals
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id text;