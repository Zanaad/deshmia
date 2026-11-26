// Monospace hash in groups of 4, and monospace UTC times (SPEC §17.2)
export function HashText({ children }: { children: string }) {
  return (
    <code style={{ fontFamily: 'var(--font-mono)', fontSize: 13, overflowWrap: 'anywhere' }}>
      {children.match(/.{1,4}/g)?.join(' ')}
    </code>
  );
}

// 2026-11-25T09:40:36.123Z -> 2026-11-25 09:40:36 UTC
export function UtcTime({ iso, seconds = false }: { iso: string; seconds?: boolean }) {
  return (
    <time className="mono" dateTime={iso}>
      {iso.slice(0, seconds ? 19 : 16).replace('T', ' ')} UTC
    </time>
  );
}
