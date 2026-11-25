// File-divider tabs on the sheet's top edge (SPEC §17.2)
import styles from './Sheet.module.css';

export function DividerTabs<T extends string>(props: {
  tabs: { id: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="tablist" className={styles.tabs}>
      {props.tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          className={styles.tab}
          aria-selected={props.value === tab.id}
          disabled={tab.disabled}
          onClick={() => props.onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
