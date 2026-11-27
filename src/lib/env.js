import { z } from 'zod';

const isProd = process.env.NODE_ENV === 'production';

/**
 * Required in production. In development: defaulted (core vars) or optional
 * (Pusher / Cloudinary / cron) until the phase that needs them.
 */
const required = (devDefault) => {
  const base = z.string().min(1);
  return isProd || devDefault === undefined ? base : base.default(devDefault);
};
const requiredInProd = () => (isProd ? z.string().min(1) : z.string().min(1).optional());
const secret = (devDefault) => {
  const base = z.string().min(32, 'must be at least 32 characters');
  return isProd ? base : base.default(devDefault);
};

// MongoDB Atlas connection string (mongodb+srv://... or mongodb://...), placeholders rejected.
const mongoUri = z
  .string()
  .min(1, 'is required: paste your Atlas connection string into .env.local')
  .refine((v) => /^mongodb(\+srv)?:\/\//.test(v), 'must start with mongodb+srv:// or mongodb://')
  .refine(
    (v) => !/[<>]/.test(v) && !/YOUR_|<password>|<user>/i.test(v),
    'still contains a placeholder - replace it with your real Atlas username and password',
  );

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  MONGODB_URI: mongoUri,
  JWT_ACCESS_SECRET: secret('dev-only-access-secret-change-me-0123456789'),
  JWT_REFRESH_SECRET: secret('dev-only-refresh-secret-change-me-0123456789'),
  APP_URL: required('http://localhost:3000'),

  PUSHER_APP_ID: requiredInProd(),
  PUSHER_SECRET: requiredInProd(),
  PUSHER_KEY: requiredInProd(),
  PUSHER_CLUSTER: requiredInProd(),
  NEXT_PUBLIC_PUSHER_KEY: requiredInProd(),
  NEXT_PUBLIC_PUSHER_CLUSTER: requiredInProd(),

  CLOUDINARY_CLOUD_NAME: requiredInProd(),
  CLOUDINARY_API_KEY: requiredInProd(),
  CLOUDINARY_API_SECRET: requiredInProd(),

  CRON_SECRET: requiredInProd(),
});

let cached;

function load() {
  if (cached) return cached;

  // Treat blank values (e.g. "KEY=" in .env) as unset.
  const raw = {};
  for (const key of Object.keys(schema.shape)) {
    const value = process.env[key];
    raw[key] = value === undefined || value === '' ? undefined : value;
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  cached = Object.freeze(parsed.data);
  return cached;
}

/**
 * Lazy, validated env access. Validation runs on first property read,
 * so `next build` does not fail when runtime-only vars are absent.
 */
export const env = new Proxy(
  {},
  {
    get: (_target, prop) => load()[prop],
    has: (_target, prop) => prop in load(),
    ownKeys: () => Reflect.ownKeys(load()),
    getOwnPropertyDescriptor: (_target, prop) => ({
      enumerable: true,
      configurable: true,
      value: load()[prop],
    }),
  },
);
