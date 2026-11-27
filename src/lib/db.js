// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor

import mongoose from 'mongoose';
import { env } from './env.js';

// Cache on globalThis so hot instances (and Next.js dev HMR) reuse one connection.
const cache = globalThis.__flightTalkMongoose ?? (globalThis.__flightTalkMongoose = { conn: null, promise: null });

function explainConnectionError(error) {
  const msg = String(error?.message ?? error);
  if (/bad auth|authentication failed/i.test(msg))
    return 'Atlas rejected the username/password. Check the database user in Atlas > Database Access (special characters in the password must be URL-encoded).';
  if (/ENOTFOUND|querySrv|ECONNREFUSED/i.test(msg))
    return `Cannot reach the Atlas cluster. Check the host in MONGODB_URI and your internet connection. (${msg})`;
  if (/Server selection timed out|ReplicaSetNoPrimary|MongoServerSelectionError/i.test(msg))
    return 'Atlas did not respond in time. Add your IP in Atlas > Network Access (0.0.0.0/0 for testing) and make sure the cluster is not paused.';
  return msg;
}

export async function connectDB() {
  if (cache.conn) return cache.conn;

  if (!cache.promise) {
    mongoose.set('strictQuery', true);
    cache.promise = mongoose.connect(env.MONGODB_URI, {
      bufferCommands: false,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000,
    });
  }

  try {
    cache.conn = await cache.promise;
  } catch (error) {
    cache.promise = null; // allow retry on next request
    throw new Error(explainConnectionError(error), { cause: error });
  }
  return cache.conn;
}

/** Round-trip ping. Returns latency in ms; throws if the DB is unreachable. */
export async function pingDB() {
  const conn = await connectDB();
  const started = Date.now();
  await conn.connection.db.admin().ping();
  return Date.now() - started;
}

export async function disconnectDB() {
  if (cache.conn) {
    await mongoose.disconnect();
    cache.conn = null;
    cache.promise = null;
  }
}
