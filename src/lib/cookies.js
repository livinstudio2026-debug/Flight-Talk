import {
  ACCESS_COOKIE,
  ACCESS_TTL_SECONDS,
  REFRESH_COOKIE,
  REFRESH_TTL_SECONDS,
} from './authConfig.js';

const base = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
});

export function setAuthCookies(response, { access, refresh }) {
  response.cookies.set(ACCESS_COOKIE, access, { ...base(), maxAge: ACCESS_TTL_SECONDS });
  response.cookies.set(REFRESH_COOKIE, refresh, { ...base(), maxAge: REFRESH_TTL_SECONDS });
  return response;
}

export function clearAuthCookies(response) {
  response.cookies.set(ACCESS_COOKIE, '', { ...base(), maxAge: 0 });
  response.cookies.set(REFRESH_COOKIE, '', { ...base(), maxAge: 0 });
  return response;
}
