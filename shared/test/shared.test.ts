import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { canonicalBytes, sha256Hex } from '../src/canonical.ts';
import { rfc7638Thumbprint } from '../src/jwk.ts';
import { parseTsaResponse } from '../src/tsa.ts';

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

it('canonicalizes per RFC 8785 (key order §3.2.3, numbers Appendix B)', async () => {
  const keys = {
    '€': 'Euro Sign',
    '\r': 'Carriage Return',
    דּ: 'Hebrew Letter Dalet With Dagesh',
    '1': 'One',
    '😀': 'Emoji: Grinning Face',
    '\u0080': 'Control',
    ö: 'Latin Small Letter O With Diaeresis',
  };
  expect(text(canonicalBytes(keys))).toBe(
    '{"\\r":"Carriage Return","1":"One","\u0080":"Control","ö":"Latin Small Letter O With Diaeresis","€":"Euro Sign","😀":"Emoji: Grinning Face","דּ":"Hebrew Letter Dalet With Dagesh"}',
  );
  const numbers = [-0, 5e-324, 1.7976931348623157e308, 9007199254740992, 1e21, 0.000001, 1e-7];
  expect(text(canonicalBytes(numbers))).toBe(
    '[0,5e-324,1.7976931348623157e+308,9007199254740992,1e+21,0.000001,1e-7]',
  );
  expect(await sha256Hex(new TextEncoder().encode('abc') as Uint8Array<ArrayBuffer>)).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

it('computes the RFC 7638 §3.1 example thumbprint', async () => {
  const n =
    '0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw';
  expect(await rfc7638Thumbprint({ kty: 'RSA', n, e: 'AQAB' })).toBe(
    'NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs',
  );
});

it('parses a real FreeTSA response', () => {
  // Query was for SHA-256("deshmia tsa test fixture")
  const info = parseTsaResponse(readFileSync(new URL('./freetsa.tsr', import.meta.url)));
  expect(info).toEqual({
    genTime: '2026-11-24T22:54:35Z',
    imprintHex: 'ef0012286572f214390d982fb29c5bcae1db5351b58f168903455e229f43ca5f',
    tsaName: 'www.freetsa.org',
  });
});
