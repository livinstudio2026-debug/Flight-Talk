import { createHash, timingSafeEqual } from 'node:crypto';
import { ApiError, json, route } from '@/lib/http';
import { env } from '@/lib/env';
import { purgeDeletedMedia } from '@/services/purgeService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const digest = (value) => createHash('sha256').update(value).digest();

// Called daily by Vercel Cron (vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET`.
// No session cookie is involved: the secret is the only way in. Without CRON_SECRET set the
// route refuses everyone (503) instead of being open.
export const GET = route(async (request) => {
  const secret = env.CRON_SECRET;
  if (!secret) throw new ApiError(503, 'Cron is not configured (CRON_SECRET is missing)');

  const given = request.headers.get('authorization') ?? '';
  if (!timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) {
    throw new ApiError(401, 'Unauthorized');
  }
  return json({ ok: true, ...(await purgeDeletedMedia()) });
});
