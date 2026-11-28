// The centered record sheet every screen sits on, with an optional margin column (SPEC §17.2)
import type { ReactNode } from 'react';
import { MarginColumn } from './MarginColumn.tsx';
import styles from './Sheet.module.css';

export function Sheet({
  children,
  margin,
  narrow = false,
}: {
  children?: ReactNode;
  margin?: ReactNode;
  narrow?: boolean;
}) {
  if (margin === undefined) {
    return <main className={`${styles.sheet} ${narrow ? styles.narrow : ''}`}>{children}</main>;
  }
  return (
    <main className={`${styles.sheet} ${styles.withMargin}`}>
      <MarginColumn>{margin}</MarginColumn>
      <div>{children}</div>
    </main>
  );
}
