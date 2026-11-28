// The five bundle checks, pure function: no network (SPEC §15)
import { bundleSchema, type Bundle, type KeysJson } from '@deshmia/shared/bundle';
import { canonicalBytes, sha256Hex } from '@deshmia/shared/canonical';
import { rfc7638Thumbprint } from '@deshmia/shared/jwk';
import { parseTsaResponse, type TsaInfo } from '@deshmia/shared/tsa';
import { telegramPostFields, type HtmlNode } from '@deshmia/shared/telegram-post';
import { xPostFields } from '@deshmia/shared/x-post';

export const STEPS = ['format', 'integrity', 'signer', 'signature', 'time'] as const;
export type StepName = (typeof STEPS)[number];

// A field whose value differs from what the sealed response says (SPEC §15 step 2)
export interface FieldChange {
  field: string;
  sealed: unknown;
}

export interface Verification {
  intact: boolean;
  failed?: StepName;
  steps: { name: StepName; ok: boolean | null }[]; // null: not run, the file did not parse
  bundle?: Bundle;
  time?: TsaInfo;
  keyId?: string; // the keys.json entry that matched step 3
  changed?: FieldChange[];
  bodyAltered?: boolean; // the sealed response no longer matches its own hash
}

export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// The browser's own HTML reader for the shared Telegram paths; the API uses cheerio
export function readHtml(html: string): HtmlNode {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  const wrap = (el: Document | Element): HtmlNode => ({
    find: (selector) => [...el.querySelectorAll(selector)].map(wrap),
    attr: (name) => ('getAttribute' in el ? (el.getAttribute(name) ?? undefined) : undefined),
    text: () => el.textContent ?? '',
  });
  return wrap(doc);
}

// Step 2 also re-derives: the body matches its hash, and the post's fields match the body (SPEC §13.1).
// It names each field that differs, so the page can mark it
async function rederive(
  bundle: Bundle,
): Promise<{ ok: boolean; changed: FieldChange[]; bodyAltered: boolean }> {
  const { manifest } = bundle;
  const unchanged = { changed: [], bodyAltered: false };
  if (manifest.mode === 'intake') return { ok: true, ...unchanged }; // only the file's hash is sealed (SPEC §5.4)
  const body = fromB64(manifest.response.body_b64);
  if ((await sha256Hex(body)) !== manifest.response.body_sha256) {
    return { ok: false, changed: [], bodyAltered: true };
  }
  let derived: Record<string, unknown>;
  try {
    const fields =
      manifest.mode === 'witness'
        ? telegramPostFields(
            readHtml(new TextDecoder('utf-8', { ignoreBOM: true }).decode(body)),
            manifest.request.url,
          )
        : xPostFields(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)));
    if (!fields || typeof fields === 'string') return { ok: false, ...unchanged }; // unreadable
    derived = fields;
  } catch {
    return { ok: false, ...unchanged };
  }
  const changed = Object.entries(manifest.fields)
    .filter(([field, value]) => canonicalJson(value) !== canonicalJson(derived[field] ?? null))
    .map(([field]) => ({ field, sealed: derived[field] }));
  return {
    ok: canonicalJson(derived) === canonicalJson(manifest.fields),
    changed,
    bodyAltered: false,
  };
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

// Optional File check for intake bundles; never part of INTACT/BROKEN (SPEC §15)
export async function fileMatches(
  bundle: Bundle,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const { manifest } = bundle;
  return manifest.mode === 'intake' && (await sha256Hex(bytes)) === manifest.fields.file_sha256;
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
  const signer = keys.keys.find(
    (k) =>
      k.thumbprint === thumbprint &&
      Date.parse(k.valid_from) <= at &&
      (k.valid_to === null || at <= Date.parse(k.valid_to)),
  );

  const body = await rederive(bundle);
  const results: Record<StepName, boolean> = {
    format: true,
    integrity: (await sha256Hex(bytes)) === bundle.manifest_sha256 && body.ok,
    signer: signer !== undefined,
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
    keyId: signer?.key_id,
    changed: body.changed,
    bodyAltered: body.bodyAltered,
  };
}
