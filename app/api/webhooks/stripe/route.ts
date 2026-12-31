// app/api/webhooks/stripe/route.ts
//
// POST /api/webhooks/stripe
// The ONLY place that should ever mark a rental as paid. The success_url
// redirect a user lands on is not proof of payment — it can be visited
// without paying, retried, or skipped if the tab closes. Stripe's webhook,
// verified with the signing secret, is the trustworthy source of truth.
//
// Register this URL in the Stripe dashboard (or `stripe listen` for local
// dev) and set STRIPE_WEBHOOK_SECRET from what it gives you.
import { NextRequest, NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import pool from "@/lib/db";
import { createTripNotification } from "@/lib/notifications/server";

// The webhook is the only trusted payment signal: the success_url redirect can
// be visited without paying, retried, or skipped if the tab closes. Keep every
// status transition here rather than in the client.
//
// The UPDATE is inlined in this route instead of living in lib/api/rentals:
// that module is imported by client components, and pulling pg/pool into the
// client bundle would ship a native driver to the browser.
type RentalStatus =
  | "pending"
  | "confirmed"
  | "payment_pending"
  | "paid"
  | "active"
  | "completed"
  | "cancelled"
  | "expired";

async function updateRentalStatus(
  rentalId: number,
  status: RentalStatus,
  stripePaymentIntentId?: string | null,
): Promise<boolean> {
  const result = await pool.query<{ rental_id: number; customer_id: number; total_amount: string }>(
    `UPDATE rentals
     SET status = $1,
         hold_expires_at = NULL,
         stripe_payment_intent_id = COALESCE($2, stripe_payment_intent_id)
     WHERE rental_id = $3
     RETURNING rental_id, customer_id, total_amount`,
    [status, stripePaymentIntentId ?? null, rentalId],
  );

  if (result.rowCount === 1 && status === "paid") {
    const row = result.rows[0];
    await createTripNotification({
      userId: row.customer_id,
      rentalId: row.rental_id,
      kind: "rental_confirmed",
      title: `Rental #${row.rental_id} confirmed`,
      body: `Payment of €${Number(row.total_amount ?? 0).toFixed(2)} received. View your booking in Trips & Rentals.`,
      data: { route: "/trips" },
    }).catch(() => {});
  } else if (result.rowCount === 1 && status === "cancelled") {
    const row = result.rows[0];
    await createTripNotification({
      userId: row.customer_id,
      rentalId: row.rental_id,
      kind: "rental_cancelled",
      title: `Rental #${row.rental_id} released — unpaid`,
      body: "Payment failed or timed out, so your booking hold was cancelled. If you were charged in error, submit a rebuttal from Trips & Rentals.",
      data: { route: "/trips" },
    }).catch(() => {});
  }

  return result.rowCount === 1;
}

export async function POST(req: NextRequest) {
  const body = await req.text(); // must be the raw body for signature verification
  const signature = req.headers.get('stripe-signature');

  if (!signature) {
    return NextResponse.json({ error: 'Missing stripe-signature header' }, { status: 400 });
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    console.error('Stripe webhook signature verification failed:', err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as import('stripe').Stripe.Checkout.Session;
      const rentalId = Number(session.metadata?.rental_id);

      if (!Number.isFinite(rentalId)) {
        console.error('checkout.session.completed missing/invalid rental_id metadata', session.id);
        break;
      }

      // session.payment_status is 'paid' for card payments completed
      // synchronously; some methods settle asynchronously and fire
      // checkout.session.async_payment_succeeded instead (handled below).
      if (session.payment_status === 'paid') {
        const applied = await updateRentalStatus(
          rentalId,
          'paid',
          String(session.payment_intent),
        );
        if (!applied) {
          console.error('checkout.session.completed: rental no longer exists', rentalId);
        }
      }
      break;
    }

    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object as import('stripe').Stripe.Checkout.Session;
      const rentalId = Number(session.metadata?.rental_id);
      if (Number.isFinite(rentalId)) {
        const applied = await updateRentalStatus(rentalId, 'paid', String(session.payment_intent));
        if (!applied) {
          console.error('checkout.session.async_payment_succeeded: rental no longer exists', rentalId);
        }
      }
      break;
    }

    case 'checkout.session.async_payment_failed':
    case 'checkout.session.expired': {
      const session = event.data.object as import('stripe').Stripe.Checkout.Session;
      const rentalId = Number(session.metadata?.rental_id);
      if (Number.isFinite(rentalId)) {
        await updateRentalStatus(rentalId, 'cancelled');
      }
      break;
    }

    default:
      // Unhandled event types are fine to ignore — Stripe sends many.
      break;
  }

  return NextResponse.json({ received: true });
}