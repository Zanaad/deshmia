// The centered record sheet every screen sits on (SPEC §17.2)
import type { ReactNode } from 'react';
import styles from './Sheet.module.css';

export function Sheet({ children }: { children?: ReactNode }) {
  return <main className={styles.sheet}>{children}</main>;
}
