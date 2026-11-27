import { NextResponse } from 'next/server';
import { pingDB } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  let database;
  try {
    database = { status: 'up', latencyMs: await pingDB() };
  } catch {
    database = { status: 'down' };
  }

  const ok = database.status === 'up';

  return NextResponse.json(
    {
      status: ok ? 'ok' : 'degraded',
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      database,
    },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
