/**
 * Verifies Phase 2 "done when": indexes exist and seed data is present.
 *   npm run db:verify
 * Exits with code 1 if anything is missing.
 */
import { connectDB, disconnectDB } from '../src/lib/db.js';
import {
  User,
  RefreshToken,
  FlightRoom,
  RoomMember,
  ChecklistTemplate,
  RoomChecklistItem,
  Message,
  RoomRead,
  AuditLog,
  Notification,
  RateLimit,
} from '../src/models/index.js';

const ALL_MODELS = [
  User,
  RefreshToken,
  FlightRoom,
  RoomMember,
  ChecklistTemplate,
  RoomChecklistItem,
  Message,
  RoomRead,
  AuditLog,
  Notification,
  RateLimit,
];

// Indexes the build guide explicitly requires.
const REQUIRED = [
  { model: FlightRoom, key: { flightNumber: 1, flightDate: 1 }, unique: true },
  { model: RoomMember, key: { roomId: 1, userId: 1 }, unique: true },
  { model: Message, key: { roomId: 1, _id: 1 } },
  { model: Message, key: { roomId: 1, senderId: 1, clientId: 1 }, unique: true }, // Phase 11 retry safety
  { model: RoomChecklistItem, key: { roomId: 1 } },
  { model: FlightRoom, key: { status: 1 } },
  { model: User, key: { employeeId: 1 }, unique: true },
  { model: User, key: { email: 1 }, unique: true },
  { model: RefreshToken, key: { expiresAt: 1 }, ttl: true },
  { model: RateLimit, key: { expiresAt: 1 }, ttl: true },
];

const sameKey = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const problems = [];

async function checkRequiredIndexes() {
  const cache = new Map();
  for (const spec of REQUIRED) {
    if (!cache.has(spec.model)) cache.set(spec.model, await spec.model.collection.indexes());
    const found = cache.get(spec.model).find((idx) => sameKey(idx.key, spec.key));
    const label = `${spec.model.collection.name}${JSON.stringify(spec.key)}`;
    if (!found) problems.push(`Missing index ${label}`);
    else if (spec.unique && !found.unique) problems.push(`Index ${label} should be unique`);
    else if (spec.ttl && found.expireAfterSeconds === undefined)
      problems.push(`Index ${label} should be a TTL index`);
  }
}

async function checkNoDrift() {
  // Compares the live database with the schemas; both lists must be empty.
  for (const Model of ALL_MODELS) {
    const { toCreate, toDrop } = await Model.diffIndexes();
    if (toCreate.length) problems.push(`${Model.collection.name}: missing ${toCreate.join(', ')}`);
    if (toDrop.length) problems.push(`${Model.collection.name}: extra ${toDrop.join(', ')}`);
  }
}

async function checkSeedData() {
  const checks = [
    ['users', await User.countDocuments(), 5],
    ['checklistTemplates (active)', await ChecklistTemplate.countDocuments({ isActive: true }), 8],
    ['flightRooms', await FlightRoom.countDocuments(), 1],
    ['roomChecklistItems', await RoomChecklistItem.countDocuments(), 8],
    ['roomMembers', await RoomMember.countDocuments({ removedAt: null }), 3],
  ];
  const sample = await FlightRoom.findOne({ flightNumber: 'SA849' });
  if (!sample) problems.push('Sample room SA849 not found (run npm run seed)');

  console.table(
    checks.map(([name, count, min]) => ({ collection: name, count, expectedAtLeast: min })),
  );
  for (const [name, count, min] of checks) {
    if (count < min) problems.push(`${name}: found ${count}, expected at least ${min}`);
  }
}

async function main() {
  const conn = await connectDB();
  console.log(`Connected to "${conn.connection.name}".\n`);

  const existing = new Set((await conn.connection.db.listCollections().toArray()).map((c) => c.name));
  const missing = ALL_MODELS.map((m) => m.collection.name).filter((n) => !existing.has(n));
  if (missing.length) problems.push(`Collections not created yet: ${missing.join(', ')}`);

  console.table(
    ALL_MODELS.map((m) => ({ collection: m.collection.name, exists: existing.has(m.collection.name) })),
  );

  await checkRequiredIndexes();
  await checkNoDrift();
  await checkSeedData();

  if (problems.length) {
    console.error('\nPhase 2 verification FAILED:');
    for (const p of problems) console.error(`  - ${p}`);
    return 1;
  }
  console.log('\nPhase 2 verification passed: collections, indexes and seed data are all in place.');
  return 0;
}

main()
  .then(async (code) => {
    await disconnectDB();
    process.exit(code);
  })
  .catch(async (error) => {
    console.error('Verify failed:', error.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  });
