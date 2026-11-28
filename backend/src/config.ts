// Env parsing with zod; fails fast on missing values (SPEC §19). Grows per milestone
import { z } from 'zod';

export const config = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    APP_ORIGIN: z.url(),
    NOTARY_ORIGIN: z.url(),
    VERIFY_ORIGIN: z.url(), // the PDF's QR code (SPEC §16)
    DB_PATH: z.string().min(1),
    DESHMIA_MASTER_KEY: z
      .base64()
      .transform((s) => Buffer.from(s, 'base64'))
      .refine((key) => key.length === 32, 'must be 32 bytes'),
    WEBHOOK_SECRET: z.string().min(32),
    SIGNING_KEY_PATH: z.string().min(1),
    TSA_PRIMARY_URL: z.url(),
    TSA_FALLBACK_URL: z.url(),
    TSA_CA_DIR: z.string().min(1),
    // Optional until M4 (x-post-notes.md); unset means mpc-tls captures and the proxy are refused
    X_API_HOST: z
      .string()
      .optional()
      .transform((s) => s || undefined),
    // The first admin, created once at startup (auth/staff.ts); the first login changes the password
    ADMIN_USERNAME: z
      .string()
      .regex(/^[a-z0-9._-]{3,32}$/)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    ADMIN_PASSWORD: z
      .string()
      .min(12)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    ALLOWED_WITNESS_HOSTS: z.string().transform((s) => s.split(',').map((h) => h.trim())),
  })
  .parse(process.env);
