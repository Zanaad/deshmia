// Allowlisted, IP-checked Telegram fetch (SPEC §14)
import { lookup } from 'node:dns';
import { BlockList, isIPv4, type LookupFunction } from 'node:net';
import { Agent, request, type Dispatcher } from 'undici';
import { AppError } from '../errors.ts';

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
blocked.addAddress('::1', 'ipv6');
blocked.addSubnet('fc00::', 7, 'ipv6');
blocked.addSubnet('fe80::', 10, 'ipv6');
// BlockList also matches IPv4-mapped IPv6 (::ffff:10.0.0.1) against the IPv4 rules
const isBlocked = (ip: string) => blocked.check(ip, isIPv4(ip) ? 'ipv4' : 'ipv6');

// Checked inside the connection's own lookup, so a DNS answer can't change after the check
export const guardedLookup =
  (resolve: LookupFunction = lookup): LookupFunction =>
  (host, options, callback) =>
    resolve(host, options, (err, address, family) => {
      if (err) return callback(err, address, family);
      const all = typeof address === 'string' ? [address] : address.map((a) => a.address);
      if (all.some(isBlocked))
        return callback(new AppError('WITNESS_HOST_BLOCKED'), address, family);
      callback(null, address, family);
    });

const MAX_BYTES = 2 * 1024 * 1024;
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export type FetchWitness = (url: string) => Promise<Buffer>;

export function witnessFetcher(
  allowedHosts: string[],
  dispatcher: Dispatcher = new Agent({ connect: { lookup: guardedLookup() } }),
  timeoutMs = 10_000,
): FetchWitness {
  return async (url) => {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      // Redirects by hand: at most 3, each to an allowlisted host; no cookies kept or sent
      for (let hops = 0; hops <= 3; hops++) {
        const { protocol, hostname } = new URL(url);
        if (protocol !== 'https:' || !allowedHosts.includes(hostname)) {
          throw new AppError('WITNESS_HOST_BLOCKED');
        }
        const res = await request(url, {
          dispatcher,
          signal,
          headers: { 'user-agent': USER_AGENT },
        });
        const { location } = res.headers;
        if (res.statusCode >= 300 && res.statusCode < 400 && typeof location === 'string') {
          await res.body.dump();
          url = new URL(location, url).href;
          continue;
        }
        if (res.statusCode !== 200) {
          await res.body.dump();
          throw new AppError('WITNESS_FETCH_FAILED');
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of res.body as AsyncIterable<Buffer>) {
          size += chunk.length;
          if (size > MAX_BYTES) {
            res.body.destroy();
            throw new AppError('WITNESS_FETCH_FAILED');
          }
          chunks.push(chunk);
        }
        return Buffer.concat(chunks);
      }
      throw new AppError('WITNESS_FETCH_FAILED');
    } catch (err) {
      // undici may wrap the lookup's error
      const cause = err instanceof AppError ? err : (err as { cause?: unknown } | null)?.cause;
      throw cause instanceof AppError ? cause : new AppError('WITNESS_FETCH_FAILED');
    }
  };
}
