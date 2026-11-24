// RFC 7638 thumbprint of an EC P-256 public key, base64url (SPEC §13.2)
export interface EcPublicJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

export function rfc7638Thumbprint(_jwk: EcPublicJwk): Promise<string> {
  throw new Error('not implemented (M1)');
}
