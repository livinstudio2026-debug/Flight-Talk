// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor
/**
 * Seed script.
 *   npm run seed         -> idempotent: creates anything missing, never overwrites
 *   npm run seed:reset   -> wipes ALL Flight Talk collections, then seeds
 *   Both refuse to run when NODE_ENV=production. Use `npm run seed:lock` before going live.
 *
 * Requires Node >= 22.12 (see package.json engines). Reads .env.local if present.
 */
import bcrypt from 'bcryptjs';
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
  ROLES,
  ROOM_STATUS,
  CHECKLIST_STATUS,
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

const DEFAULT_SEED_PASSWORD = 'FlightTalk@123'; // published in the README: demo data only
const SEED_PASSWORD = process.env.SEED_PASSWORD || DEFAULT_SEED_PASSWORD;

/** Demo accounts with a published password must never be created on a live system. */
function assertSafeToSeed() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Refusing to seed with NODE_ENV=production. Seed only development/demo databases; ' +
        'on a live system create accounts from the Staff page.',
    );
  }
}
const DEPARTMENT = 'Ground Operations';

const USERS = [
  { name: 'Meena Manager', employeeId: 'EMP001', email: 'manager@flighttalk.test', role: ROLES.MANAGER },
  { name: 'Sam Supervisor', employeeId: 'EMP002', email: 'supervisor@flighttalk.test', role: ROLES.SUPERVISOR },
  { name: 'Arun', employeeId: 'EMP101', email: 'arun@flighttalk.test', role: ROLES.STAFF },
  { name: 'Bala', employeeId: 'EMP102', email: 'bala@flighttalk.test', role: ROLES.STAFF },
  { name: 'Charan', employeeId: 'EMP103', email: 'charan@flighttalk.test', role: ROLES.STAFF },
];

const DEFAULT_CHECKLIST = [
  'Passenger disembarking',
  'Baggage unloading',
  'Aircraft cleaning',
  'Refuelling',
  'Catering',
  'Technical inspection',
  'Passenger boarding',
  'Final departure preparation',
];

const SAMPLE_ROOM = { flightNumber: 'SA849', origin: 'CJB', destination: 'DXB' };

async function reset() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to reset a production database.');
  }
  for (const Model of ALL_MODELS) {
    await Model.deleteMany({});
  }
  console.log('Reset: all collections cleared.');
}

async function seedUsers() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);
  const result = {};

  for (const u of USERS) {
    result[u.employeeId] = await User.findOneAndUpdate(
      { employeeId: u.employeeId },
      {
        $setOnInsert: {
          ...u,
          department: DEPARTMENT,
          passwordHash,
          isActive: true,
          mustChangePassword: false,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  }
  return result;
}

async function seedTemplate() {
  const items = [];
  for (const [index, label] of DEFAULT_CHECKLIST.entries()) {
    items.push(
      await ChecklistTemplate.findOneAndUpdate(
        { label },
        { $setOnInsert: { label, sortOrder: index + 1, isActive: true } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ),
    );
  }
  return items;
}

/** Copy active template items into a room (the snapshot rule). */
async function snapshotChecklist(roomId) {
  const templates = await ChecklistTemplate.find({ isActive: true }).sort({ sortOrder: 1 });
  await RoomChecklistItem.insertMany(
    templates.map((t) => ({
      roomId,
      label: t.label,
      sortOrder: t.sortOrder,
      status: CHECKLIST_STATUS.PENDING,
    })),
  );
}

async function seedSampleRoom(users) {
  const manager = users.EMP001;
  const staff = [users.EMP101, users.EMP102, users.EMP103];
  const flightDate = new Date().toISOString().slice(0, 10);

  let room = await FlightRoom.findOne({ flightNumber: SAMPLE_ROOM.flightNumber, flightDate });
  let created = false;

  if (!room) {
    room = await FlightRoom.create({
      ...SAMPLE_ROOM,
      flightDate,
      scheduledDeparture: new Date(Date.now() + 2 * 60 * 60 * 1000),
      status: ROOM_STATUS.ACTIVE,
      createdBy: manager._id,
    });
    created = true;
  }

  // Also repairs a room left without items by an interrupted earlier run.
  if ((await RoomChecklistItem.countDocuments({ roomId: room._id })) === 0) {
    await snapshotChecklist(room._id);
  }

  for (const member of staff) {
    await RoomMember.updateOne(
      { roomId: room._id, userId: member._id },
      { $setOnInsert: { assignedBy: manager._id, assignedAt: new Date() } },
      { upsert: true },
    );
  }

  return { room, created };
}

async function main() {
  assertSafeToSeed();
  const shouldReset = process.argv.includes('--reset');

  const conn = await connectDB();
  console.log(`Connected to database "${conn.connection.name}".`);

  if (shouldReset) await reset();

  // Make sure every index (unique + TTL) exists.
  for (const Model of ALL_MODELS) {
    await Model.syncIndexes();
  }
  console.log('Indexes synced.');

  const users = await seedUsers();
  await seedTemplate();
  const { room, created } = await seedSampleRoom(users);

  const itemCount = await RoomChecklistItem.countDocuments({ roomId: room._id });
  const memberCount = await RoomMember.countDocuments({ roomId: room._id, removedAt: null });

  console.log(
    `Sample room ${room.flightNumber} (${room.flightDate}) ${created ? 'created' : 'already existed'}: ` +
      `${itemCount} checklist items, ${memberCount} staff assigned.`,
  );

  if (SEED_PASSWORD === DEFAULT_SEED_PASSWORD) {
    console.log(
      '\n!! These accounts use the PUBLISHED demo password. Before going live run:\n' +
        '   npm run seed:lock     (forces every seeded account to choose a new password at next sign-in)',
    );
  }
  console.log('\nSeeded accounts (password for all):', SEED_PASSWORD);
  console.table(
    USERS.map((u) => ({ name: u.name, employeeId: u.employeeId, email: u.email, role: u.role })),
  );
}

main()
  .then(() => disconnectDB())
  .then(() => process.exit(0))
  .catch(async (error) => {
    console.error('Seed failed:', error.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  });
