-- Specialist analysis credits.
--
-- Free accounts get a small number of analyses per 24h window; pro accounts
-- are unlimited and faster. The columns are nullable-free with defaults so
-- existing users keep working after the migration.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS analysis_plan VARCHAR(20) NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS analysis_credits INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS analysis_credits_reset_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours';

COMMENT ON COLUMN users.analysis_plan IS
  'Specialist analysis plan: free (credited, slower) or pro (unlimited, faster).';
COMMENT ON COLUMN users.analysis_credits IS
  'Remaining free analyses; ignored when analysis_plan is pro.';
COMMENT ON COLUMN users.analysis_credits_reset_at IS
  'When the free credit allowance refills.';