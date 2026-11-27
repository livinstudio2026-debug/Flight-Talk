// Minimal fetch client with a cookie jar, shared by the test scripts.
export const BASE = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const PASSWORD = process.env.SEED_PASSWORD ?? 'FlightTalk@123';

export const newJar = () => new Map();

function storeCookies(jar, res) {
  for (const line of res.headers.getSetCookie()) {
    const [pair, ...attrs] = line.split(';');
    const index = pair.indexOf('=');
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === '';
    if (expired) jar.delete(name);
    else jar.set(name, value);
  }
}

export async function call(path, { method = 'GET', body, jar, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (jar?.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(BASE + path, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  if (jar) storeCookies(jar, res);
  const raw = await res.text();
  let json = null;
  if ((res.headers.get('content-type') ?? '').includes('json')) {
    try {
      json = JSON.parse(raw);
    } catch {
      /* ignore */
    }
  }
  return { status: res.status, json, text: raw, headers: res.headers };
}

/** Logs in and returns { status, jar }. */
export async function loginAs(identifier, password = PASSWORD) {
  const jar = newJar();
  const res = await call('/api/auth/login', { method: 'POST', body: { identifier, password }, jar });
  return { ...res, jar };
}

export function makeChecker() {
  const state = { passed: 0, failed: 0 };
  return {
    state,
    check(name, condition, detail = '') {
      if (condition) {
        state.passed += 1;
        console.log(`  \u2713 ${name}`);
      } else {
        state.failed += 1;
        console.log(`  \u2717 ${name}${detail !== '' ? `  -> ${detail}` : ''}`);
      }
    },
    section: (title) => console.log(`\n${title}`),
  };
}

export async function callForm(path, { form, jar, headers = {} } = {}) {
  const h = { ...headers };
  if (jar?.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(BASE + path, { method: 'POST', headers: h, body: form, redirect: 'manual' });
  if (jar) storeCookies(jar, res);
  const raw = await res.text();
  let json = null;
  if ((res.headers.get('content-type') ?? '').includes('json')) {
    try {
      json = JSON.parse(raw);
    } catch {
      json = null;
    }
  }
  return { status: res.status, json, text: raw, headers: res.headers };
}
