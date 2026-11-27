import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/withAuth';
import { resolveMediaUrl } from '@/services/mediaService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Voice notes and photos. ?size=thumb gives the small version of a photo (used inside chat bubbles).
// Access is checked on every request, then the browser is sent to a signed Cloudinary link.
export const GET = withAuth(async (request, { user, params }) => {
  const thumb = new URL(request.url).searchParams.get('size') === 'thumb';
  const { url, kind } = await resolveMediaUrl(user, params.messageId, { thumb });
  return NextResponse.redirect(url, {
    status: 302,
    // Voice: always re-check. Photos: the browser may reuse the link for a few minutes (a chat with
    // many photos would otherwise hit the database for each one on every redraw).
    headers: { 'Cache-Control': kind === 'image' ? 'private, max-age=300' : 'private, no-store' },
  });
});
