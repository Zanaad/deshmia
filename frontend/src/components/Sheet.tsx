// The centered record sheet every screen sits on, with an optional margin column (SPEC §17.2)
import type { ReactNode } from 'react';
import { MarginColumn } from './MarginColumn.tsx';
import styles from './Sheet.module.css';

export function Sheet({ children, margin }: { children?: ReactNode; margin?: ReactNode }) {
  if (margin === undefined) return <main className={styles.sheet}>{children}</main>;
  return (
    <main className={`${styles.sheet} ${styles.withMargin}`}>
      <MarginColumn>{margin}</MarginColumn>
      <div>{children}</div>
    </main>
  );
}
