import { SignJWT, jwtVerify } from 'jose';
import { env } from './env.js';
import { ACCESS_TTL_SECONDS, JWT_AUDIENCE, JWT_ISSUER } from './authConfig.js';

const secretKey = () => new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export async function signAccessToken({ sub, role }) {
  return new SignJWT({ role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .sign(secretKey());
}

/** Returns the payload, or null for any invalid/expired/misconfigured case. */
export async function verifyAccessToken(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithms: ['HS256'],
    });
    return payload;
  } catch {
    return null;
  }
}
