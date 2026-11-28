// Bundle and Manifest types + zod schemas (SPEC §13.1). Strict: unknown keys are format errors
import { z } from 'zod';

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
const base64 = z.base64();

const chainFields = {
  protocol_no: z.string().regex(/^\d{4}\/\d{2}\/\d{4,}$/),
  captured_at: z.iso.datetime(),
  prev_seal_hash: hex64,
  key_id: z.string().min(1),
};

const mpcTlsManifest = z.strictObject({
  ...chainFields,
  mode: z.literal('mpc-tls'),
  server_name: z.string().min(1),
  request: z.strictObject({ method: z.string(), target: z.string() }),
  response: z.strictObject({
    status: z.number().int(),
    headers: z.record(z.string(), z.string()),
    body_b64: base64,
    body_sha256: hex64,
  }),
  fields: z.strictObject({
    post_id: z.string(),
    author_id: z.string(),
    author_handle: z.string(),
    created_at: z.string(),
    full_text: z.string(),
    in_reply_to_id: z.string().nullable(),
    media_urls: z.array(z.string()),
  }),
  not_revealed: z.array(
    z.strictObject({
      dir: z.enum(['sent', 'recv']),
      what: z.enum(['header', 'headers']),
      name: z.string(),
    }),
  ),
});

const witnessManifest = z.strictObject({
  ...chainFields,
  mode: z.literal('witness'),
  server_name: z.literal('t.me'),
  request: z.strictObject({ method: z.literal('GET'), url: z.string() }),
  response: z.strictObject({ status: z.number().int(), body_b64: base64, body_sha256: hex64 }),
  fields: z.strictObject({
    channel: z.string(),
    post_id: z.string(),
    author_name: z.string(),
    posted_at: z.string(),
    post_text: z.string(),
    media_urls: z.array(z.string()),
  }),
  not_revealed: z.tuple([]),
});

// SPEC §5.4: a client's file, of which only the hash and these facts are sealed
export const INTAKE_MEDIA_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/zip',
] as const;
export const PLATFORMS = [
  'whatsapp',
  'viber',
  'instagram',
  'facebook',
  'tiktok',
  'telegram',
  'other',
] as const;
export const INTAKE_MAX_BYTES = 50 * 1024 * 1024;

export const intakeFields = z.strictObject({
  file_sha256: hex64,
  size_bytes: z.number().int().min(1).max(INTAKE_MAX_BYTES),
  media_type: z.enum(INTAKE_MEDIA_TYPES),
  platform: z.enum(PLATFORMS),
});

const intakeManifest = z.strictObject({
  ...chainFields,
  mode: z.literal('intake'),
  fields: intakeFields,
  not_revealed: z.tuple([]),
});

export const manifestSchema = z.discriminatedUnion('mode', [
  mpcTlsManifest,
  witnessManifest,
  intakeManifest,
]);
export type Manifest = z.infer<typeof manifestSchema>;

export const ecPublicJwkSchema = z.strictObject({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string(),
  y: z.string(),
});

export const bundleSchema = z.strictObject({
  format: z.literal('deshmia/1'),
  manifest: manifestSchema,
  manifest_sha256: hex64,
  signature: z.strictObject({
    alg: z.literal('ES256'),
    encoding: z.literal('ieee-p1363'),
    value_b64: base64,
  }),
  timestamp: z.strictObject({ tsa: z.string(), response_b64: base64, gen_time: z.iso.datetime() }),
  public_key_jwk: ecPublicJwkSchema,
});
export type Bundle = z.infer<typeof bundleSchema>;

// SPEC §15: the TSA check anyone can run, shown on the verify page and the PDF
export const opensslVerifyCommand = (manifestSha256: string) =>
  `openssl ts -verify -digest ${manifestSha256} -in timestamp.tsr -CAfile cacert.pem`;

// keys.json and GET /keys (SPEC §13.2)
export const keysJsonSchema = z.object({
  keys: z.array(
    z.object({
      key_id: z.string(),
      thumbprint: z.string(),
      jwk: ecPublicJwkSchema,
      valid_from: z.iso.datetime(),
      valid_to: z.iso.datetime().nullable(),
    }),
  ),
});
export type KeysJson = z.infer<typeof keysJsonSchema>;
