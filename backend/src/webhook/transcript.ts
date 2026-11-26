// Parses the verifier transcript into request, status, headers, body (SPEC §11.1)

export interface ParsedTranscript {
  method: string;
  target: string;
  host: string | null;
  status: number;
  headers: Record<string, string>; // revealed response headers, lower-cased names
  body: Buffer | null; // null when not fully revealed or not byte-exact
}

// Unrevealed bytes arrive as \0 runs; treat each run as a line break between revealed parts
const lines = (head: string) => head.split(/\0+|\r\n/).filter(Boolean);

function headerMap(headerLines: string[]) {
  const map: Record<string, string> = {};
  for (const line of headerLines) {
    const m = /^([A-Za-z0-9-]+):[ \t]*(.*)$/.exec(line);
    if (m) map[m[1]!.toLowerCase()] = m[2]!;
  }
  return map;
}

// Chunked framing: <hex size>\r\n<data>\r\n ... 0\r\n\r\n
function dechunk(raw: Buffer): Buffer | null {
  const out: Buffer[] = [];
  let at = 0;
  for (;;) {
    const eol = raw.indexOf('\r\n', at);
    if (eol < 0) return null;
    const size = parseInt(raw.subarray(at, eol).toString('latin1').split(';')[0]!, 16);
    if (Number.isNaN(size)) return null;
    if (size === 0) return Buffer.concat(out);
    out.push(raw.subarray(eol + 2, eol + 2 + size));
    at = eol + 2 + size + 2;
    if (at > raw.length) return null;
  }
}

export function parseTranscript(
  sent: string,
  recv: string,
  recvLength: number,
): ParsedTranscript | null {
  const request = /^([A-Z]+) (\S+) HTTP\/1\.[01]$/.exec(lines(sent)[0] ?? '');
  // The header/body separator is usually unrevealed: then the body is the last revealed part
  const sep = recv.indexOf('\r\n\r\n');
  const lastZero = recv.lastIndexOf('\0');
  // A blank line at the very end is the chunked terminator, not the separator
  const [head, bodyText] =
    sep >= 0 && sep + 4 < recv.length
      ? [recv.slice(0, sep), recv.slice(sep + 4)]
      : [recv.slice(0, lastZero + 1), recv.slice(lastZero + 1)];
  const [statusLine, ...headerLines] = lines(head);
  const status = /^HTTP\/1\.[01] (\d{3})/.exec(statusLine ?? '');
  if (!request || !status) return null;

  const headers = headerMap(headerLines);
  // Lossy UTF-8 decoding changes the length: then the body bytes are not exact
  const exact =
    Buffer.byteLength(recv) === recvLength && bodyText !== '' && !bodyText.includes('\0');
  const raw = exact ? Buffer.from(bodyText) : null;
  const body =
    raw && headers['transfer-encoding']?.toLowerCase() === 'chunked' ? dechunk(raw) : raw;
  return {
    method: request[1]!,
    target: request[2]!,
    host: headerMap(lines(sent).slice(1)).host ?? null,
    status: Number(status[1]),
    headers,
    body,
  };
}
