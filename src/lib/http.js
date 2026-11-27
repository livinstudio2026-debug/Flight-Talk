import { NextResponse } from 'next/server';
import { ApiError } from './errors.js';

export { ApiError };

/** JSON response that must never be cached (auth data). */
export function json(data, status = 200, headers = {}) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export function errorResponse(error) {
  if (error instanceof ApiError) {
    return json(
      { error: { message: error.message, ...(error.details ? { details: error.details } : {}) } },
      error.status,
      error.headers,
    );
  }
  console.error('[api] unhandled error:', error);
  return json({ error: { message: 'Something went wrong. Please try again.' } }, 500);
}

/** Wraps a Route Handler so thrown ApiErrors become clean JSON responses. */
export function route(handler) {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export function getClientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') ?? 'unknown';
}

/**
 * CSRF defence in depth (cookies are also SameSite=Lax): a browser-supplied Origin
 * must match the host being called. Requests without Origin (curl, tests) pass.
 */
export function assertSameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return;
  const expected = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '')
    .split(',')[0]
    .trim();
  let originHost;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError(403, 'Invalid request origin');
  }
  if (originHost !== expected) throw new ApiError(403, 'Cross-origin requests are not allowed');
}

export function validate(schema, value) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(400, 'Invalid input', {
      details: parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

/** Parse + validate a JSON body with a Zod schema. */
export async function parseJson(request, schema) {
  let body;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, 'Request body must be valid JSON');
  }
  return validate(schema, body);
}

/** Like parseJson, but an empty body is treated as `{}` (for endpoints whose body is optional). */
export async function parseOptionalJson(request, schema) {
  const text = await request.text();
  let body = {};
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      throw new ApiError(400, 'Request body must be valid JSON');
    }
  }
  return validate(schema, body);
}

/** Parse + validate URL query params with a Zod schema. Blank values (?search=) count as absent. */
export function parseQuery(request, schema) {
  const raw = {};
  for (const [key, value] of request.nextUrl.searchParams) {
    if (value !== '') raw[key] = value;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError(400, 'Invalid query', {
      details: parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}
