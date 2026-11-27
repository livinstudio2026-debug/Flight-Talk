import { MongoMemoryServer } from 'mongodb-memory-server';

let server;

/**
 * Starts an in-memory MongoDB and points the app at it. Call in beforeAll, BEFORE the first
 * import of anything that reads `env` (use dynamic import() for the modules under test).
 */
export async function startDb() {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = `${server.getUri()}flight-talk-test`;
  const { connectDB } = await import('../../src/lib/db.js');
  await connectDB();
  const models = await import('../../src/models/index.js');
  // Build the unique/TTL indexes exactly like the real database has them.
  const all = Object.values(models).filter((m) => typeof m?.syncIndexes === 'function');
  await Promise.all(all.map((m) => m.syncIndexes()));
  return models;
}

export async function stopDb() {
  const { disconnectDB } = await import('../../src/lib/db.js');
  await disconnectDB();
  await server?.stop();
}

/** Empties every collection (keeps indexes). */
export async function clearDb(models) {
  const all = Object.values(models).filter((m) => typeof m?.deleteMany === 'function');
  await Promise.all(all.map((m) => m.deleteMany({})));
}
