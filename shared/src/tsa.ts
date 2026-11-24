// Parses an RFC 3161 timestamp response (SPEC §12.5, §15 step 5)
export interface TsaInfo {
  genTime: string;
  imprintHex: string;
  tsaName: string;
}

export function parseTsaResponse(_der: Uint8Array): TsaInfo {
  throw new Error('not implemented (M1)');
}
