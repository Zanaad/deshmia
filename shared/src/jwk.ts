// RFC 7638 thumbprint of a public key, base64url (SPEC §13.2)
export interface EcPublicJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

// RSA only so the RFC 7638 §3.1 example can be tested
type RsaPublicJwk = { kty: 'RSA'; n: string; e: string };

export async function rfc7638Thumbprint(jwk: EcPublicJwk | RsaPublicJwk): Promise<string> {
  // Required members only, in lexicographic order, no whitespace (RFC 7638 §3.2)
  const members =
    jwk.kty === 'EC'
      ? { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }
      : { e: jwk.e, kty: jwk.kty, n: jwk.n };
  const input = new TextEncoder().encode(JSON.stringify(members)) as Uint8Array<ArrayBuffer>;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  return btoa(String.fromCharCode(...digest))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
