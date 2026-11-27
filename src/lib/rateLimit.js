import RateLimit from '../models/RateLimit.js';
import { connectDB } from './db.js';

/**
 * Fixed-window counter stored in MongoDB (works across serverless instances).
 * Returns { allowed, remaining, retryAfterSeconds }.
 */
export async function consumeRateLimit(key, { limit, windowSeconds }) {
  await connectDB();
  const now = new Date();

  // 1) Live window: atomically increment.
  let doc = await RateLimit.findOneAndUpdate(
    { key, expiresAt: { $gt: now } },
    { $inc: { count: 1 } },
    { returnDocument: 'after' },
  );

  // 2) No live window: start a new one (also replaces an expired, not-yet-purged doc).
  if (!doc) {
    try {
      doc = await RateLimit.findOneAndUpdate(
        { key },
        { $set: { count: 1, expiresAt: new Date(now.getTime() + windowSeconds * 1000) } },
        { upsert: true, returnDocument: 'after' },
      );
    } catch (error) {
      if (error?.code !== 11000) throw error; // concurrent first request created it
      doc = await RateLimit.findOneAndUpdate(
        { key },
        { $inc: { count: 1 } },
        { returnDocument: 'after' },
      );
    }
  }

  const retryAfterSeconds = Math.max(1, Math.ceil((doc.expiresAt.getTime() - now.getTime()) / 1000));
  return { allowed: doc.count <= limit, remaining: Math.max(0, limit - doc.count), retryAfterSeconds };
}

export async function clearRateLimit(key) {
  await connectDB();
  await RateLimit.deleteOne({ key });
}

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Removes every counter whose key starts with `prefix` (e.g. all IP lockouts of one account). */
export async function clearRateLimitPrefix(prefix) {
  await connectDB();
  await RateLimit.deleteMany({ key: { $regex: `^${escapeRegex(prefix)}` } });
}

/** Read-only: when does this counter's live window end, if it is at or over `limit`? (null = not limited) */
export async function limitedUntil(key, limit) {
  await connectDB();
  const doc = await RateLimit.findOne({ key, expiresAt: { $gt: new Date() } });
  return doc && doc.count >= limit ? doc.expiresAt : null;
}

/** Read-only check: is this counter at or over `limit` inside a live window? */
export async function isRateLimited(key, limit) {
  return (await limitedUntil(key, limit)) !== null;
}
