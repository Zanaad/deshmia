// RFC 3161 query, POST with fallback, openssl verify (SPEC §12.5 step 4)
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { parseTsaResponse } from '@deshmia/shared/tsa';

const run = promisify(execFile);

export interface TsaConfig {
  urls: string[];
  caDir: string;
}

export interface Timestamp {
  tsa: string;
  responseB64: string;
  genTime: string;
}

// <caDir>/<second-level label of the host>/cacert.pem [+ tsa.crt], e.g. freetsa.org -> freetsa
function caFiles(caDir: string, host: string): string[] {
  const labels = host.split('.');
  const dir = join(caDir, labels.length > 1 ? labels[labels.length - 2]! : host);
  const untrusted = join(dir, 'tsa.crt');
  return [
    '-CAfile',
    join(dir, 'cacert.pem'),
    ...(existsSync(untrusted) ? ['-untrusted', untrusted] : []),
  ];
}

export async function timestamp(cfg: TsaConfig, data: Uint8Array): Promise<Timestamp> {
  const dir = await mkdtemp(join(tmpdir(), 'deshmia-tsa-'));
  try {
    const dataFile = join(dir, 'data');
    const query = join(dir, 'q.tsq');
    const reply = join(dir, 'r.tsr');
    await writeFile(dataFile, data);
    await run('openssl', ['ts', '-query', '-data', dataFile, '-sha256', '-cert', '-out', query]);
    const body = await readFile(query);
    for (const url of cfg.urls) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/timestamp-query' },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) continue;
        const der = Buffer.from(await res.arrayBuffer());
        await writeFile(reply, der);
        const host = new URL(url).hostname;
        await run('openssl', [
          'ts',
          '-verify',
          '-queryfile',
          query,
          '-in',
          reply,
          ...caFiles(cfg.caDir, host),
        ]);
        return {
          tsa: host,
          responseB64: der.toString('base64'),
          genTime: parseTsaResponse(der).genTime,
        };
      } catch {
        // Unreachable, timed out or failed verification: try the next TSA
      }
    }
    throw new Error('every TSA failed');
  } finally {
    await rm(dir, { recursive: true, force: true }); // step 6
  }
}
