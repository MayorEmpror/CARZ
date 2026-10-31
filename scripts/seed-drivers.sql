-- Test-only seed: driver accounts for exercising the /driver dashboard.
-- Not part of the app schema. Passwords are all 'driver123' (bcrypt hash below
-- is for that literal string) so the flow can be driven from a browser.
--
-- users has UNIQUE(email, role), not UNIQUE(email), so a driver may share an
-- email with a customer account — these deliberately reuse existing emails.

INSERT INTO users (full_name, email, phone, password_hash, role)
VALUES
  -- $2b$10$E1I.jdABBB0Pk6el7A0RCuy8Ym/PzIF0ZkDQWn4n4O7LeyBZnwvpe = 'driver123'
  ('Imran Shah',   'imran.driver@example.com',  '+15550101', '$2b$10$E1I.jdABBB0Pk6el7A0RCuy8Ym/PzIF0ZkDQWn4n4O7LeyBZnwvpe', 'driver'),
  ('Sana Yousuf',  'sana.driver@example.com',   '+15550102', '$2b$10$E1I.jdABBB0Pk6el7A0RCuy8Ym/PzIF0ZkDQWn4n4O7LeyBZnwvpe', 'driver'),
  ('Bilal Ahmed',  'bilal.driver@example.com',  '+15550103', '$2b$10$E1I.jdABBB0Pk6el7A0RCuy8Ym/PzIF0ZkDQWn4n4O7LeyBZnwvpe', 'driver')
ON CONFLICT (email, role) DO NOTHING;

SELECT user_id, full_name, role FROM users WHERE role = 'driver' ORDER BY user_id;