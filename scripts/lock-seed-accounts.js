/**
 * Go-live helper: forces every seeded demo account (EMP001, EMP002, EMP101-EMP103) to choose a
 * new password at next sign-in, and signs out their existing sessions.
 *
 *   npm run seed:lock
 *
 * Safe to repeat. Accounts whose password was already changed (passwordChangedAt set) are skipped,
 * so it never re-locks people who have already moved off the published demo password.
 */
import { connectDB, disconnectDB } from '../src/lib/db.js';
import { User, RefreshToken } from '../src/models/index.js';

const SEEDED_IDS = ['EMP001', 'EMP002', 'EMP101', 'EMP102', 'EMP103'];

async function main() {
  await connectDB();
  const users = await User.find({
    employeeId: { $in: SEEDED_IDS },
    $or: [{ passwordChangedAt: null }, { passwordChangedAt: { $exists: false } }],
  }).select('_id employeeId');

  if (users.length === 0) {
    console.log('Nothing to do: every seeded account has already changed its password.');
    return;
  }

  const ids = users.map((u) => u._id);
  await User.updateMany({ _id: { $in: ids } }, { $set: { mustChangePassword: true } });
  await RefreshToken.updateMany({ userId: { $in: ids }, revokedAt: null }, { $set: { revokedAt: new Date() } });
  console.log(`Locked ${users.length} seeded account(s): ${users.map((u) => u.employeeId).join(', ')}.`);
  console.log('They must now choose a new password at next sign-in.');
}

main()
  .then(() => disconnectDB())
  .then(() => process.exit(0))
  .catch(async (error) => {
    console.error('Failed:', error.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  });
