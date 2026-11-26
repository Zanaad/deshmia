// The five bundle checks, pure function: no network, no DOM (SPEC §15)
import { bundleSchema, type Bundle, type KeysJson } from '@deshmia/shared/bundle';
import { canonicalBytes, sha256Hex } from '@deshmia/shared/canonical';
import { rfc7638Thumbprint } from '@deshmia/shared/jwk';
import { parseTsaResponse, type TsaInfo } from '@deshmia/shared/tsa';
import { xPostFields } from '@deshmia/shared/x-post';

export const STEPS = ['format', 'integrity', 'signer', 'signature', 'time'] as const;
export type StepName = (typeof STEPS)[number];

export interface Verification {
  intact: boolean;
  failed?: StepName;
  steps: { name: StepName; ok: boolean | null }[]; // null: not run, the file did not parse
  bundle?: Bundle;
  time?: TsaInfo;
}

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Step 2 also re-derives: the body matches its hash, and an X post's fields match the body (SPEC §13.1)
async function bodyConsistent(bundle: Bundle): Promise<boolean> {
  const { manifest } = bundle;
  const body = fromB64(manifest.response.body_b64);
  if ((await sha256Hex(body)) !== manifest.response.body_sha256) return false;
  if (manifest.mode !== 'mpc-tls') return true; // witness fields: M5
  try {
    const fields = xPostFields(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)));
    return canonicalJson(fields) === canonicalJson(manifest.fields);
  } catch {
    return false;
  }
}
const canonicalJson = (v: unknown) => new TextDecoder().decode(canonicalBytes(v));

async function signatureValid(bundle: Bundle, bytes: Uint8Array<ArrayBuffer>): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      bundle.public_key_jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    // WebCrypto ECDSA signatures are IEEE P1363, the bundle's encoding
    const signature = fromB64(bundle.signature.value_b64);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, bytes);
  } catch {
    return false;
  }
}

function readToken(bundle: Bundle): TsaInfo | undefined {
  try {
    return parseTsaResponse(fromB64(bundle.timestamp.response_b64));
  } catch {
    return undefined;
  }
}

export async function verifyBundle(text: string, keys: KeysJson): Promise<Verification> {
  let parsed;
  try {
    parsed = bundleSchema.safeParse(JSON.parse(text));
  } catch {
    parsed = undefined;
  }
  if (!parsed?.success) {
    return {
      intact: false,
      failed: 'format',
      steps: STEPS.map((name) => ({ name, ok: name === 'format' ? false : null })),
    };
  }

  const bundle = parsed.data;
  const bytes = canonicalBytes(bundle.manifest);
  const token = readToken(bundle);
  // The signer window uses the TSA-signed time, not the editable gen_time field
  const at = Date.parse(token?.genTime ?? bundle.timestamp.gen_time);
  const thumbprint = await rfc7638Thumbprint(bundle.public_key_jwk);

  const results: Record<StepName, boolean> = {
    format: true,
    integrity:
      (await sha256Hex(bytes)) === bundle.manifest_sha256 && (await bodyConsistent(bundle)),
    signer: keys.keys.some(
      (k) =>
        k.thumbprint === thumbprint &&
        Date.parse(k.valid_from) <= at &&
        (k.valid_to === null || at <= Date.parse(k.valid_to)),
    ),
    signature: await signatureValid(bundle, bytes),
    time:
      token !== undefined &&
      token.imprintHex === bundle.manifest_sha256 &&
      Date.parse(token.genTime) === Date.parse(bundle.timestamp.gen_time),
  };
  const failed = STEPS.find((name) => !results[name]);
  return {
    intact: failed === undefined,
    failed,
    steps: STEPS.map((name) => ({ name, ok: results[name] })),
    bundle,
    time: token,
  };
}
