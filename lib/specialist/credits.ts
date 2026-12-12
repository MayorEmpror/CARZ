import pool from "@/lib/db";
import {
  FREE_ANALYSIS_CREDITS,
  FREE_ANALYSIS_RESET_MS,
  type AnalysisPlan,
} from "./analysis-plan";

export type AnalysisQuota = {
  plan: AnalysisPlan;
  /** null means unlimited (pro). */
  credits: number | null;
  resetAt: string | null;
};

type QuotaRow = {
  analysis_plan: string;
  analysis_credits: number;
  analysis_credits_reset_at: Date | string;
};

function toIso(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

export async function getAnalysisQuota(userId: number): Promise<AnalysisQuota> {
  const { rows } = await pool.query<QuotaRow>(
    `SELECT analysis_plan, analysis_credits, analysis_credits_reset_at
     FROM users
     WHERE user_id = $1`,
    [userId],
  );

  if (rows.length === 0) return { plan: "free", credits: 0, resetAt: null };

  const row = rows[0];
  const plan: AnalysisPlan = row.analysis_plan === "pro" ? "pro" : "free";
  const resetAt = toIso(row.analysis_credits_reset_at);

  if (plan === "pro") return { plan, credits: null, resetAt };

  // Refill lazily so a card that has been sitting past its window does not
  // show zero credits until the user next opens the page.
  if (new Date(resetAt).getTime() < Date.now()) {
    const nextReset = new Date(Date.now() + FREE_ANALYSIS_RESET_MS);
    await pool.query(
      `UPDATE users
       SET analysis_credits = $2, analysis_credits_reset_at = $3
       WHERE user_id = $1`,
      [userId, FREE_ANALYSIS_CREDITS, nextReset],
    );
    return { plan, credits: FREE_ANALYSIS_CREDITS, resetAt: nextReset.toISOString() };
  }

  return { plan, credits: row.analysis_credits, resetAt };
}

export type ConsumeResult = AnalysisQuota & {
  ok: boolean;
  error?: string;
};

/**
 * Consume one free analysis under a row lock. Pro accounts never decrement.
 * The caller must treat a false result as "do not start the analysis".
 */
export async function consumeAnalysisCredit(userId: number): Promise<ConsumeResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const { rows } = await client.query<QuotaRow>(
      `SELECT analysis_plan, analysis_credits, analysis_credits_reset_at
       FROM users
       WHERE user_id = $1
       FOR UPDATE`,
      [userId],
    );

    if (rows.length === 0) {
      await client.query("ROLLBACK");
      return { ok: false, plan: "free", credits: 0, resetAt: null, error: "User not found" };
    }

    const row = rows[0];
    const plan: AnalysisPlan = row.analysis_plan === "pro" ? "pro" : "free";
    let resetAt = new Date(toIso(row.analysis_credits_reset_at));
    let credits = row.analysis_credits;

    if (plan === "free" && resetAt.getTime() < Date.now()) {
      credits = FREE_ANALYSIS_CREDITS;
      resetAt = new Date(Date.now() + FREE_ANALYSIS_RESET_MS);
      await client.query(
        `UPDATE users
         SET analysis_credits = $2, analysis_credits_reset_at = $3
         WHERE user_id = $1`,
        [userId, credits, resetAt],
      );
    }

    if (plan === "free") {
      if (credits <= 0) {
        await client.query("ROLLBACK");
        return {
          ok: false,
          plan,
          credits: 0,
          resetAt: resetAt.toISOString(),
          error: "No analysis credits left",
        };
      }

      credits -= 1;
      await client.query(
        `UPDATE users SET analysis_credits = $2 WHERE user_id = $1`,
        [userId, credits],
      );
    }

    await client.query("COMMIT");
    return {
      ok: true,
      plan,
      credits: plan === "pro" ? null : credits,
      resetAt: resetAt.toISOString(),
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}