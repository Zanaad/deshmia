// Round SVG stamp with seal and crack animations (SPEC §17.2)
import { useId, useState } from 'react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import styles from './Stamp.module.css';

export interface StampProps {
  state: 'idle' | 'sealing' | 'sealed' | 'intact' | 'broken';
  protocolNo: string;
  time: string;
  hash: string;
}

const CRACK = 'M62,2 L56,30 L65,52 L55,78 L63,100 L58,118';
const LEFT_HALF = `${CRACK} L0,120 L0,0 Z`;
const RIGHT_HALF = `${CRACK} L120,120 L120,0 Z`;

// Read once per mount, so each stamp follows the current setting
const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Stamp({ state, protocolNo, time, hash }: StampProps) {
  const { t } = useTranslation();
  const id = useId();
  const [reduced] = useState(prefersReducedMotion);
  const animated = !reduced && (state === 'sealing' || state === 'broken');
  const color = state === 'broken' ? 'var(--broken)' : 'var(--stamp)';
  const label = t(`stamp.${state}`, { protocolNo });

  if (state === 'idle') {
    return (
      <svg
        className={styles.stamp}
        viewBox="0 0 120 120"
        role="img"
        aria-label={label}
        data-state={state}
        data-animated="false"
      >
        <circle
          cx="60"
          cy="60"
          r="56"
          fill="none"
          strokeDasharray="4 4"
          style={{ stroke: 'var(--rule)' }}
        />
      </svg>
    );
  }

  const ring = `${protocolNo} · ${time.replace('T', ' ').replace(/\.\d+/, '').replace('Z', '')} UTC · ${hash.slice(0, 16)}`;
  const body = `${id}-body`;
  // Without animation, motion starts at the final values
  const from = <T,>(start: T) => (animated ? start : false);

  return (
    <svg
      className={styles.stamp}
      viewBox="0 0 120 120"
      role="img"
      aria-label={label}
      data-state={state}
      data-animated={String(animated)}
    >
      <defs>
        <path id={`${id}-ring`} d="M60,60 m-47,0 a47,47 0 1,1 94,0 a47,47 0 1,1 -94,0" />
        {/* Ink settle: displacement fades from 6 to 0 after the press */}
        <filter id={`${id}-ink`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" />
          <feDisplacementMap in="SourceGraphic" scale="0">
            {animated && state === 'sealing' && (
              <animate attributeName="scale" values="6;0" begin="0.16s" dur="0.3s" fill="freeze" />
            )}
          </feDisplacementMap>
        </filter>
        <clipPath id={`${id}-left`}>
          <path d={LEFT_HALF} />
        </clipPath>
        <clipPath id={`${id}-right`}>
          <path d={RIGHT_HALF} />
        </clipPath>
        <g id={body} style={{ fill: color, stroke: color }}>
          <circle cx="60" cy="60" r="57" fill="none" strokeWidth="2" />
          <circle cx="60" cy="60" r="39" fill="none" strokeWidth="1" />
          <text fontSize="6.4" style={{ fontFamily: 'var(--font-mono)', stroke: 'none' }}>
            <textPath href={`#${id}-ring`}>{ring}</textPath>
          </text>
          <text
            x="60"
            y="58"
            textAnchor="middle"
            fontSize="12"
            fontWeight="600"
            style={{ fontFamily: 'var(--font-serif)', stroke: 'none' }}
          >
            DËSHMIA
          </text>
          <text
            x="60"
            y="72"
            textAnchor="middle"
            fontSize="8"
            letterSpacing="2"
            style={{ fontFamily: 'var(--font-sans)', stroke: 'none' }}
          >
            · ASTRA ·
          </text>
        </g>
      </defs>

      {state === 'broken' ? (
        <>
          {/* Halves part by 3 px after the 400 ms crack stroke */}
          <motion.g
            clipPath={`url(#${id}-left)`}
            initial={from({ x: 0 })}
            animate={{ x: -1.5 }}
            transition={{ delay: 0.4, duration: 0.2 }}
          >
            <use href={`#${body}`} />
          </motion.g>
          <motion.g
            clipPath={`url(#${id}-right)`}
            initial={from({ x: 0 })}
            animate={{ x: 1.5 }}
            transition={{ delay: 0.4, duration: 0.2 }}
          >
            <use href={`#${body}`} />
          </motion.g>
          <motion.path
            data-crack
            d={CRACK}
            fill="none"
            strokeWidth="1.5"
            style={{ stroke: 'var(--broken)' }}
            initial={from({ pathLength: 0 })}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.4 }}
          />
        </>
      ) : (
        <motion.g
          style={{ transformOrigin: '60px 60px' }}
          filter={state === 'sealing' ? `url(#${id}-ink)` : undefined}
          initial={from({ scale: 1.15, rotate: 4 })}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
        >
          <use href={`#${body}`} />
        </motion.g>
      )}
    </svg>
  );
}
