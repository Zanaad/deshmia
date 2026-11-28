// PDF certificate for one seal, in any of the four languages (SPEC §16)
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { HTML_LANG, type Lang, type RecommendedMode } from '@deshmia/shared/api-types';
import { opensslVerifyCommand, type Bundle } from '@deshmia/shared/bundle';
import bcms from '@deshmia/shared/i18n/bcms.json' with { type: 'json' };
import en from '@deshmia/shared/i18n/en.json' with { type: 'json' };
import mk from '@deshmia/shared/i18n/mk.json' with { type: 'json' };
import sq from '@deshmia/shared/i18n/sq.json' with { type: 'json' };
import { rfc7638Thumbprint } from '@deshmia/shared/jwk';

export interface CertificateInput {
  bundle: Bundle;
  caseCode: string;
  recommendedMode: RecommendedMode;
  lang: Lang;
  verifyOrigin: string;
}

// Full IBM Plex TTFs: Latin, Latin Extended and Cyrillic in one file each (pdf/fonts/OFL.txt)
const font = (name: string) => readFileSync(new URL(`./fonts/${name}.ttf`, import.meta.url));
const SANS = font('IBMPlexSans-Regular');
const SANS_SEMIBOLD = font('IBMPlexSans-SemiBold');
const MONO = font('IBMPlexMono-Regular');
const STRINGS: Record<Lang, unknown> = { sq, en, mk, bcms };

// SPEC §17.2 tokens
const hex = (h: string) =>
  rgb(...([1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]));
const INK = hex('#1B1F24');
const MUTED = hex('#5B6169');
const RULE = hex('#D9D3C7');
const STAMP = hex('#1E4BA8');
const CAUTION = hex('#7A5A00');

// A4 in points, 20 mm margins
const [W, H, M] = [595.28, 841.89, 56.7];
const WIDTH = W - 2 * M;

export async function certificatePdf(input: CertificateInput): Promise<Uint8Array> {
  const { bundle, caseCode, recommendedMode, lang, verifyOrigin } = input;
  const { manifest } = bundle;
  const lookup = (key: string) =>
    key
      .split('.')
      .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], STRINGS[lang]);
  const tr = (key: string, vars: Record<string, string> = {}): string => {
    const value = lookup(key);
    if (typeof value !== 'string') throw new Error(`missing i18n key ${key}`);
    return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => vars[name] ?? '');
  };
  const list = (key: string) => lookup(key) as string[];

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const sans = await doc.embedFont(SANS, { subset: true });
  const bold = await doc.embedFont(SANS_SEMIBOLD, { subset: true });
  const mono = await doc.embedFont(MONO, { subset: true });
  doc.setTitle(`${tr('certificate.title')} ${manifest.protocol_no}`);
  doc.setLanguage(HTML_LANG[lang]);
  doc.setCreator('Dëshmia');

  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const need = (height: number) => {
    if (y - height >= M + 24) return;
    page = doc.addPage([W, H]);
    y = H - M;
  };

  // Words longer than the line (hashes, URLs) break by character
  const wrap = (text: string, f: PDFFont, size: number, width = WIDTH): string[] =>
    text
      .replace(/[\r\t]/g, ' ')
      .split('\n')
      .flatMap((para) => {
        const lines: string[] = [];
        let line = '';
        for (const word of para.split(' ')) {
          const next = line ? `${line} ${word}` : word;
          if (f.widthOfTextAtSize(next, size) <= width) {
            line = next;
            continue;
          }
          if (line) lines.push(line);
          line = '';
          for (const ch of word) {
            if (f.widthOfTextAtSize(line + ch, size) > width) {
              lines.push(line);
              line = '';
            }
            line += ch;
          }
        }
        lines.push(line);
        return lines;
      });

  const text = (
    value: string,
    { f = sans, size = 10.5, color = INK, gap = 4, indent = 0, right = 0 } = {},
  ) => {
    for (const line of wrap(value, f, size, WIDTH - indent - right)) {
      need(size * 1.45);
      page.drawText(line, { x: M + indent, y: y - size, size, font: f, color });
      y -= size * 1.45;
    }
    y -= gap;
  };
  const row = (label: string, value: string, f = sans) => {
    need(36);
    text(label, { size: 8.5, color: MUTED, gap: 1 });
    text(value, { f, size: f === mono ? 9.5 : 10.5, gap: 7 });
  };
  const heading = (value: string) => {
    need(48);
    if (y < H - M) {
      // A rule separates sections, but never opens a page
      y -= 6;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.75, color: RULE });
      y -= 10;
    }
    text(value, { f: bold, size: 13, gap: 6 });
  };
  const bullets = (items: string[]) => {
    for (const item of items) {
      need(16);
      page.drawText('•', { x: M, y: y - 10.5, size: 10.5, font: sans, color: INK });
      text(item, { indent: 12, gap: 2 });
    }
    y -= 4;
  };
  const groups = (h: string) => h.match(/.{1,4}/g)!.join(' ');
  const value = (key: string, v: unknown): string =>
    v === null
      ? '—'
      : Array.isArray(v)
        ? v.join('\n') || '—'
        : key === 'platform'
          ? tr(`platforms.${String(v)}`)
          : String(v);

  // Stamp, top right: the console's stamp without the ring (SPEC §17.2)
  const [cx, cy] = [W - M - 40, H - M - 34];
  page.drawCircle({ x: cx, y: cy, size: 38, borderColor: STAMP, borderWidth: 1.5 });
  page.drawCircle({ x: cx, y: cy, size: 26, borderColor: STAMP, borderWidth: 0.75 });
  const centered = (s: string, f: PDFFont, size: number, at: number) =>
    page.drawText(s, {
      x: cx - f.widthOfTextAtSize(s, size) / 2,
      y: at,
      size,
      font: f,
      color: STAMP,
    });
  centered('DËSHMIA', bold, 9, cy + 1);
  centered('· ASTRA ·', sans, 6.5, cy - 9);

  // Title and intro stay clear of the stamp
  text(tr('certificate.title'), { f: bold, size: 18, gap: 2, right: 100 });
  text(tr('certificate.intro'), { size: 9.5, color: MUTED, gap: 0, right: 100 });
  y = Math.min(y, cy - 46);
  if (recommendedMode === 'defer') text(tr('seal.deferCaution'), { f: bold, color: CAUTION });

  heading(tr('certificate.record'));
  row(tr('verify.protocolNo'), manifest.protocol_no, mono);
  row(tr('seal.caseCode'), caseCode, mono);
  const serverName = 'server_name' in manifest ? ` · ${manifest.server_name}` : '';
  row(
    tr('caseDetail.mode'),
    `${tr(`caseDetail.modes.${manifest.mode}`)}${serverName}\n${tr(`trust.${manifest.mode}`)}`,
  );

  heading(tr('certificate.content'));
  for (const [key, v] of Object.entries(manifest.fields)) {
    if (key === 'file_sha256') row(tr(`seal.fields.${key}`), groups(String(v)), mono);
    else row(tr(`seal.fields.${key}`), value(key, v));
  }

  heading(tr('certificate.seal'));
  row(tr('verify.fingerprint'), groups(bundle.manifest_sha256), mono);
  row(
    tr('verify.timestamp'),
    `${bundle.timestamp.gen_time.replace('T', ' ').replace('Z', '')} UTC · ${bundle.timestamp.tsa}`,
    mono,
  );
  row(tr('certificate.keyId'), manifest.key_id, mono);
  row(tr('certificate.thumbprint'), await rfc7638Thumbprint(bundle.public_key_jwk), mono);

  const kind = manifest.mode === 'intake' ? 'intake' : 'items';
  heading(tr('seal.proves.title'));
  bullets(list(`seal.proves.${kind}`));
  heading(tr('seal.notProves.title'));
  bullets(list(`seal.notProves.${kind}`));

  // QR to the public verifier, drawn as vector modules
  const url = `${verifyOrigin}/verify`;
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules;
  const cell = 3;
  const side = qr.size * cell;
  need(side + 60); // the heading never sits alone at a page foot
  heading(tr('certificate.check'));
  const top = y;
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (!qr.get(r, c)) continue;
      page.drawRectangle({
        x: M + c * cell,
        y: top - (r + 1) * cell,
        width: cell,
        height: cell,
        color: INK,
      });
    }
  }
  const textX = side + 16;
  y = top;
  text(tr('certificate.checkOnline'), { indent: textX, gap: 4 });
  text(url, { f: mono, size: 9.5, indent: textX, gap: 8 });
  y = Math.min(y, top - side - 10);
  text(tr('certificate.checkOpenssl'), { gap: 3 });
  text(opensslVerifyCommand(bundle.manifest_sha256), { f: mono, size: 8.5, gap: 4 });

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const footer = `${manifest.protocol_no} · ${tr('certificate.page', { n: String(i + 1), total: String(pages.length) })}`;
    p.drawText(footer, { x: M, y: M - 12, size: 8, font: sans, color: MUTED });
  });
  return doc.save();
}
