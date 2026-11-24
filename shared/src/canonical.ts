// RFC 8785 canonical bytes of a manifest and SHA-256 hex (SPEC §12.5)
import canonicalize from 'canonicalize';

export function canonicalBytes(manifest: unknown): Uint8Array<ArrayBuffer> {
  const json = canonicalize(manifest);
  if (json === undefined) throw new Error('manifest cannot be canonicalized');
  return new TextEncoder().encode(json) as Uint8Array<ArrayBuffer>;
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}
