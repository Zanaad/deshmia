// RFC 8785 canonical bytes of a manifest and SHA-256 hex (SPEC §12.5)
export function canonicalBytes(_manifest: unknown): Uint8Array {
  throw new Error('not implemented (M1)');
}

export function sha256Hex(_bytes: Uint8Array): Promise<string> {
  throw new Error('not implemented (M1)');
}
