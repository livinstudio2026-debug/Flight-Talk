import bcrypt from 'bcryptjs';

export const PASSWORD = 'Passw0rd-Test';

// Cheap hash so tests stay fast (the app itself uses BCRYPT_COST = 12).
export const testHash = () => bcrypt.hash(PASSWORD, 4);

let counter = 0;
const next = () => (counter += 1);

export async function makeUser(models, overrides = {}) {
  const n = next();
  return models.User.create({
    name: `User ${n}`,
    employeeId: `T${String(n).padStart(4, '0')}`,
    email: `user${n}@test.local`,
    role: models.ROLES.STAFF,
    passwordHash: await testHash(),
    ...overrides,
  });
}

export async function makeRoom(models, createdBy, overrides = {}) {
  const n = next();
  return models.FlightRoom.create({
    flightNumber: `TS${n}`,
    flightDate: '2030-01-01',
    origin: 'CJB',
    destination: 'DXB',
    scheduledDeparture: new Date(Date.now() + 2 * 3600_000),
    createdBy: createdBy._id,
    ...overrides,
  });
}

export const assign = (models, room, user, by, extra = {}) =>
  models.RoomMember.create({ roomId: room._id, userId: user._id, assignedBy: by._id, ...extra });

export async function makeChecklist(models, room, labels = ['One', 'Two', 'Three']) {
  return models.RoomChecklistItem.insertMany(
    labels.map((label, i) => ({ roomId: room._id, label, sortOrder: i + 1 })),
  );
}
