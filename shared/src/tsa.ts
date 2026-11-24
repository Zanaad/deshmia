// Parses an RFC 3161 timestamp response (SPEC §12.5, §15 step 5)
import { fromBER } from 'asn1js';
import { Certificate, RelativeDistinguishedNames, SignedData, TimeStampResp, TSTInfo } from 'pkijs';

export interface TsaInfo {
  genTime: string;
  imprintHex: string;
  tsaName: string;
}

function asn1(der: ArrayBuffer | Uint8Array) {
  const parsed = fromBER(new Uint8Array(der));
  if (parsed.offset === -1) throw new Error('TSA response is not valid DER');
  return parsed.result;
}

function commonName(name: RelativeDistinguishedNames): string {
  const cn = name.typesAndValues.find((t) => t.type === '2.5.4.3');
  return cn ? String((cn.value as { valueBlock: { value: unknown } }).valueBlock.value) : '';
}

export function parseTsaResponse(der: Uint8Array): TsaInfo {
  const resp = new TimeStampResp({ schema: asn1(der) });
  // 0 granted, 1 grantedWithMods (RFC 3161 §2.4.2)
  if (resp.status.status > 1 || !resp.timeStampToken) throw new Error('TSA did not grant');
  const signed = new SignedData({ schema: resp.timeStampToken.content });
  const eContent = signed.encapContentInfo.eContent;
  if (!eContent) throw new Error('timestamp token has no TSTInfo');
  const tst = new TSTInfo({ schema: asn1(eContent.getValue()) });

  const imprint = new Uint8Array(tst.messageImprint.hashedMessage.getValue());
  // TSTInfo.tsa if it is a directory name, else the first certificate's subject
  const named = tst.tsa?.value instanceof RelativeDistinguishedNames ? tst.tsa.value : undefined;
  const cert = signed.certificates?.find((c): c is Certificate => c instanceof Certificate);
  return {
    genTime: tst.genTime.toISOString().replace('.000Z', 'Z'),
    imprintHex: Array.from(imprint, (b) => b.toString(16).padStart(2, '0')).join(''),
    tsaName: named ? commonName(named) : cert ? commonName(cert.subject) : '',
  };
}
