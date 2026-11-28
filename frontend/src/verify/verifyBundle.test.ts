// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { keysJsonSchema, type Bundle } from '@deshmia/shared/bundle';
import { canonicalBytes, sha256Hex } from '@deshmia/shared/canonical';
import { fileMatches, verifyBundle } from './verifyBundle.ts';
import intact from './fixtures/freetsa.deshmia?raw';
import otherSeal from './fixtures/digicert.deshmia?raw';
import keysJson from './fixtures/keys.json';
import telegramPage from '../../../backend/test/fixtures/telegram-post.html?raw';

// Real bundles sealed by M1 against FreeTSA and DigiCert, with that run's public key
const keys = keysJsonSchema.parse(keysJson);
const edit = (change: (b: Bundle & { manifest: { fields: { full_text: string } } }) => void) => {
  const bundle = JSON.parse(intact);
  change(bundle);
  return JSON.stringify(bundle);
};
const failedStep = async (text: string, k = keys) => (await verifyBundle(text, k)).failed;

it('passes an intact bundle and names the first failing step of a broken one', async () => {
  const result = await verifyBundle(intact, keys);
  expect(result.intact).toBe(true);
  expect(result.keyId).toBe('astra-2026-11');
  expect(result.steps.map((s) => s.ok)).toEqual([true, true, true, true, true]);
  expect(result.time).toMatchObject({
    genTime: '2026-11-25T09:40:36Z',
    tsaName: 'www.freetsa.org',
  });

  expect(await failedStep('{"format":')).toBe('format');
  expect((await verifyBundle('not json', keys)).steps.map((s) => s.ok)).toEqual([
    false,
    null,
    null,
    null,
    null,
  ]);

  // One changed byte in full_text
  expect(
    await failedStep(
      edit(
        (b) =>
          (b.manifest.fields.full_text = b.manifest.fields.full_text.replace('where', 'wheRe')),
      ),
    ),
  ).toBe('integrity');
  // The same edit with a recomputed hash: the fields no longer re-derive from the body
  const rehashed = JSON.parse(
    edit((b) => (b.manifest.fields.full_text = 'I know you work hard.')),
  ) as Bundle;
  rehashed.manifest_sha256 = await sha256Hex(canonicalBytes(rehashed.manifest));
  expect(await failedStep(JSON.stringify(rehashed))).toBe('integrity');
  // The page can name the changed field and show what the sealed response says (SPEC §15 step 2)
  const sealedText = (
    JSON.parse(intact) as Bundle & { manifest: { fields: { full_text: string } } }
  ).manifest.fields.full_text;
  expect(result.changed).toEqual([]);
  expect((await verifyBundle(JSON.stringify(rehashed), keys)).changed).toEqual([
    { field: 'full_text', sealed: sealedText },
  ]);
  // An edited response no longer matches its own hash: it is reported as such, not field by field
  const bodyEdit = await verifyBundle(
    edit((b) => ((b.manifest as { response: { body_b64: string } }).response.body_b64 = 'e30=')),
    keys,
  );
  expect(bodyEdit).toMatchObject({ failed: 'integrity', bodyAltered: true, changed: [] });

  // A foreign key, and ASTRA's key outside its validity window
  const foreign = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ]);
  const { x, y } = await crypto.subtle.exportKey('jwk', foreign.publicKey);
  expect(
    await failedStep(edit((b) => (b.public_key_jwk = { kty: 'EC', crv: 'P-256', x: x!, y: y! }))),
  ).toBe('signer');
  const retired = { keys: [{ ...keys.keys[0]!, valid_to: '2026-11-01T00:00:00Z' }] };
  expect(await failedStep(intact, retired)).toBe('signer');

  // A flipped signature byte
  expect(
    await failedStep(
      edit((b) => {
        const sig = Uint8Array.from(atob(b.signature.value_b64), (c) => c.charCodeAt(0));
        sig[10]! ^= 1;
        b.signature.value_b64 = btoa(String.fromCharCode(...sig));
      }),
    ),
  ).toBe('signature');

  // Another seal's TSA token, and an edited gen_time
  const otherToken = (JSON.parse(otherSeal) as Bundle).timestamp.response_b64;
  expect(await failedStep(edit((b) => (b.timestamp.response_b64 = otherToken)))).toBe('time');
  expect(await failedStep(edit((b) => (b.timestamp.gen_time = '2026-11-25T09:41:00Z')))).toBe(
    'time',
  );
});

it('accepts the intake format and matches only the original file (SPEC §15 File)', async () => {
  const original = new TextEncoder().encode('chat export\n') as Uint8Array<ArrayBuffer>;
  const changed = new TextEncoder().encode('chat exporT\n') as Uint8Array<ArrayBuffer>;
  const bundle = JSON.parse(intact) as Bundle;
  const { protocol_no, captured_at, prev_seal_hash, key_id } = bundle.manifest;
  bundle.manifest = {
    protocol_no,
    captured_at,
    prev_seal_hash,
    key_id,
    mode: 'intake',
    fields: {
      file_sha256: await sha256Hex(original),
      size_bytes: original.length,
      media_type: 'text/plain',
      platform: 'viber',
    },
    not_revealed: [],
  };
  // The format passes; integrity fails only because this manifest was never sealed
  expect(await failedStep(JSON.stringify(bundle))).toBe('integrity');
  // A file name is a format error: names must never ride along (invariant 11)
  const named = JSON.parse(JSON.stringify(bundle));
  named.manifest.fields.file_name = 'x.txt';
  expect(await failedStep(JSON.stringify(named))).toBe('format');
  expect(await fileMatches(bundle, original)).toBe(true);
  expect(await fileMatches(bundle, changed)).toBe(false);
  expect(await fileMatches(JSON.parse(intact) as Bundle, original)).toBe(false); // not an intake bundle
});

it('re-derives a Telegram post from the sealed page, as the API reads it (SPEC §13.1)', async () => {
  const body = new TextEncoder().encode(telegramPage);
  const bundle = JSON.parse(intact) as Bundle;
  const { protocol_no, captured_at, prev_seal_hash, key_id } = bundle.manifest;
  const witness = {
    protocol_no,
    captured_at,
    prev_seal_hash,
    key_id,
    mode: 'witness' as const,
    server_name: 't.me' as const,
    request: { method: 'GET' as const, url: 'https://t.me/s/durov/575' },
    response: {
      status: 200,
      body_b64: btoa(Array.from(body, (b) => String.fromCharCode(b)).join('')),
      body_sha256: await sha256Hex(body),
    },
    // The same fields policy.test.ts expects from the API's cheerio reader
    fields: {
      channel: 'durov',
      post_id: '575',
      author_name: 'Pavel Durov',
      posted_at: '2026-11-27T23:00:04+00:00',
      post_text:
        "🚨 iPhone users are being hacked on a massive scale.\n\nIf your iOS is even slightly outdated, all your data is at risk.\n\nJust opening a website can be enough to get you hacked.\n\nWe're sending this warning to all our users on older iOS versions:",
      media_urls: [telegramPage.match(/photo_wrap[^>]*background-image:url\('([^']+)'\)/)![1]!],
    },
    not_revealed: [] as [],
  };
  const rehash = async (manifest: Bundle['manifest']) =>
    JSON.stringify({
      ...bundle,
      manifest,
      manifest_sha256: await sha256Hex(canonicalBytes(manifest)),
    });
  // Integrity passes; the signature fails only because this manifest was never sealed
  expect(await failedStep(await rehash(witness))).toBe('signature');
  const edited = { ...witness, fields: { ...witness.fields, post_text: 'I know you work hard' } };
  const editedResult = await verifyBundle(await rehash(edited), keys);
  expect(editedResult.failed).toBe('integrity');
  expect(editedResult.changed).toEqual([{ field: 'post_text', sealed: witness.fields.post_text }]);
});
