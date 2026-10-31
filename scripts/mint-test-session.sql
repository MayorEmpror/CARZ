-- Test helper: mint a session for a user by email+role, returning the session id.
-- Used by scripts/exercise-hire-flow.sh to drive the hire flow over HTTP.
--
-- sessions.session_id is a uuid and is the value the app reads from the
-- `session_id` cookie (see lib/IAM/session.ts), so this is all that's needed to
-- act as a given user. gen_random_uuid() is deterministic per (email, role) via
-- md5, so re-running the script reuses the same session instead of littering
-- the sessions table.
INSERT INTO sessions (session_id, user_id, expires_at)
VALUES (
  md5($1 || $2)::uuid,
  (SELECT user_id FROM users WHERE email = $1 AND role = $2),
  NOW() + INTERVAL '2 hours'
)
ON CONFLICT (session_id) DO UPDATE SET expires_at = NOW() + INTERVAL '2 hours'
RETURNING session_id;