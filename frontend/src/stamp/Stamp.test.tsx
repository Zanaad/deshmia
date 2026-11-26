// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import '../i18n/index.ts';
import { Stamp, type StampProps } from './Stamp.tsx';

const props = {
  protocolNo: '2026/11/0001',
  time: '2026-11-25T09:40:36Z',
  hash: '7ddea88ef6926589acc59908',
};
const STATES: StampProps['state'][] = ['idle', 'sealing', 'sealed', 'intact', 'broken'];

function prefersReducedMotion(reduce: boolean) {
  window.matchMedia = (query: string) =>
    ({
      matches: reduce && query.includes('reduce'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList;
}
const svgOf = (state: StampProps['state']) =>
  render(<Stamp state={state} {...props} />).container.querySelector('svg')!;

afterEach(cleanup);

it('renders every state, and animates only sealing and broken unless motion is reduced', () => {
  prefersReducedMotion(false);
  for (const state of STATES) {
    const svg = svgOf(state);
    expect(svg.dataset.state).toBe(state);
    expect(svg.getAttribute('aria-label')).not.toBe('');
    if (state !== 'idle')
      expect(svg.textContent).toContain(
        '2026/11/0001 · 2026-11-25 09:40:36 UTC · 7ddea88ef6926589',
      );
    expect(svg.dataset.animated).toBe(String(state === 'sealing' || state === 'broken'));
    cleanup();
  }
  expect(svgOf('broken').querySelector('[data-crack]')).not.toBeNull();
  cleanup();

  prefersReducedMotion(true);
  for (const state of STATES) {
    const svg = svgOf(state);
    expect(svg.dataset.animated).toBe('false');
    expect(svg.querySelectorAll('animate')).toHaveLength(0);
    cleanup();
  }
});
