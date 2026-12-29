import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/IAM/session";
import {
  ANALYSIS_DELAY_MS,
  type AnalysisPlan,
} from "@/lib/specialist/analysis-plan";
import { consumeAnalysisCredit } from "@/lib/specialist/credits";

export const runtime = "nodejs";

/**
 * Start a specialist analysis and reserve one free credit.
 *
 * The credit is checked and consumed server-side; the client never decides
 * whether it may run. Pro accounts bypass the decrement and get the short
 * delay; free accounts get the longer one and refill after 24h.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Sign in to run a specialist analysis." },
      { status: 401 },
    );
  }

  let body: { carId?: unknown };
  try {
    body = (await req.json()) as { carId?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const carId = Number(body.carId);
  if (!Number.isInteger(carId) || carId <= 0) {
    return NextResponse.json({ ok: false, error: "Invalid carId" }, { status: 400 });
  }

  const quota = await consumeAnalysisCredit(user.user_id);
  if (!quota.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: quota.error,
        plan: quota.plan,
        credits: quota.credits,
        resetAt: quota.resetAt,
      },
      { status: 402 },
    );
  }

  return NextResponse.json({
    ok: true,
    plan: quota.plan,
    credits: quota.credits,
    resetAt: quota.resetAt,
    delayMs: ANALYSIS_DELAY_MS[quota.plan],
  });
}