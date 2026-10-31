// Generates the bcrypt hash used by scripts/seed-drivers.sql.
//
// Run: node scripts/hash-driver-password.mjs driver123
//
// The seed SQL has to carry a real hash because login verifies against it —
// a placeholder would create driver accounts that exist but can never sign in,
// which is worse than not seeding them at all.
import bcrypt from 'bcrypt';

const password = process.argv[2] ?? 'driver123';
const hash = await bcrypt.hash(password, 10);
console.log(hash);