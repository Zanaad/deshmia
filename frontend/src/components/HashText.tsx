// Monospace hash shown in groups of 4 (SPEC §17.2)
export function HashText({ children }: { children: string }) {
  return (
    <code style={{ fontFamily: 'var(--font-mono)', fontSize: 13, overflowWrap: 'anywhere' }}>
      {children.match(/.{1,4}/g)?.join(' ')}
    </code>
  );
}
