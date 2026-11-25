// 120 px left column for protocol no., date and stamp slot (SPEC §17.2)
import type { ReactNode } from 'react';
import styles from './Sheet.module.css';

export function MarginColumn({ children }: { children?: ReactNode }) {
  return <aside className={styles.margin}>{children}</aside>;
}
