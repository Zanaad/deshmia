// Vibe stickers (SPEC §17.4): drawn from a picture's colours only, so the sticker never shows its content
export type Rgb = [number, number, number];
export const STYLES = ['bubble', 'pastel', 'sunset', 'retro', 'midnight'] as const;
export const MORE_STYLES = ['neon', 'comic', 'glitter'] as const;
export type Style = (typeof STYLES)[number] | (typeof MORE_STYLES)[number];

const SIZE = 512; // WhatsApp, Viber and Telegram sticker size
const FALLBACK: Rgb[] = [
  [255, 122, 162],
  [255, 196, 87],
  [120, 196, 255],
];

// Three lively colours from a 32×32 thumbnail; chat screenshots are mostly white and grey
export async function coloursOfImage(file: Blob): Promise<Rgb[]> {
  const bitmap = await createImageBitmap(file, { resizeWidth: 32, resizeHeight: 32 });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, 32, 32);
  const buckets = new Map<number, { score: number; sum: Rgb; n: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const saturation = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    const bucket = buckets.get(key) ?? { score: 0, sum: [0, 0, 0], n: 0 };
    bucket.score += 0.15 + saturation;
    bucket.sum = [bucket.sum[0] + r, bucket.sum[1] + g, bucket.sum[2] + b];
    bucket.n += 1;
    buckets.set(key, bucket);
  }
  const picked: Rgb[] = [];
  for (const { sum, n } of [...buckets.values()].sort((a, b) => b.score - a.score)) {
    const colour = sum.map((v) => Math.round(v / n)) as Rgb;
    if (picked.every((p) => distance(p, colour) > 60)) picked.push(colour);
    if (picked.length === 3) break;
  }
  return [...picked, ...FALLBACK].slice(0, 3).map(liven);
}

// A link has no picture: its colours come from the address, the same link always the same
export function coloursOfText(text: string): Rgb[] {
  const seed = hash(text);
  return [0, 1, 2].map((i) => hsl((((seed >> (i * 7)) % 360) + i * 110) % 360, 0.75, 0.62));
}

export function seedOf(colours: Rgb[]) {
  return hash(colours.flat().join(','));
}

const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mix = (a: Rgb, b: Rgb, t: number): Rgb =>
  a.map((v, i) => Math.round(v + (b[i]! - v) * t)) as Rgb;
const css = ([r, g, b]: Rgb, alpha = 1) => `rgba(${r},${g},${b},${alpha})`;
const isDark = ([r, g, b]: Rgb) => r * 0.3 + g * 0.59 + b * 0.11 < 110;

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function hsl(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as Rgb;
}

// Greys become a soft tint, so even a plain screenshot gives a cheerful sticker
function liven(c: Rgb): Rgb {
  const spread = Math.max(...c) - Math.min(...c);
  return spread > 40 ? c : mix(c, FALLBACK[hash(c.join()) % 3]!, 0.6);
}

function palette(style: Style, [a, b, c]: [Rgb, Rgb, Rgb]): { fill: [Rgb, Rgb]; accent: Rgb } {
  switch (style) {
    case 'pastel':
      return { fill: [mix(a, [255, 255, 255], 0.55), mix(b, [255, 255, 255], 0.6)], accent: c };
    case 'sunset':
      return { fill: [mix(a, [255, 120, 80], 0.45), mix(b, [255, 200, 90], 0.5)], accent: c };
    case 'midnight':
      return {
        fill: [
          [27, 33, 72],
          [58, 44, 110],
        ],
        accent: mix(a, [255, 240, 200], 0.4),
      };
    case 'neon':
      return {
        fill: [
          [18, 16, 26],
          [32, 26, 44],
        ],
        accent: mix(a, [255, 255, 255], 0.2),
      };
    default:
      return { fill: [a, b], accent: c };
  }
}

// A soft, wobbly blob; the seed picks how it wobbles
function blob(ctx: CanvasRenderingContext2D, seed: number, cx: number, cy: number, r: number) {
  const lobes = 3 + (seed % 4);
  const phase = (seed % 628) / 100;
  const points = Array.from({ length: 48 }, (_, i) => {
    const angle = (i / 48) * Math.PI * 2;
    const radius = r * (1 + 0.06 * Math.sin(lobes * angle + phase));
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius] as const;
  });
  ctx.beginPath();
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length]!;
    if (i === 0) ctx.moveTo((x + nx) / 2, (y + ny) / 2);
    else ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  });
  const [x0, y0] = points[0]!;
  const [x1, y1] = points[1]!;
  ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  ctx.closePath();
}

function speech(ctx: CanvasRenderingContext2D) {
  ctx.beginPath();
  ctx.roundRect(56, 70, 400, 300, 120);
  ctx.moveTo(150, 350);
  ctx.lineTo(110, 450);
  ctx.lineTo(230, 362);
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const radius = i % 2 ? r * 0.35 : r;
    const angle = (i / 8) * Math.PI * 2 - Math.PI / 2;
    ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
}

function face(ctx: CanvasRenderingContext2D, seed: number, ink: string, blush: string, y: number) {
  const mood = seed % 4;
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    const x = 256 + side * 62;
    ctx.beginPath();
    if (mood === 0 || (mood === 2 && side === 1)) {
      ctx.arc(x, y + 8, 22, Math.PI * 1.15, Math.PI * 1.85); // happy ^ or a wink
      ctx.stroke();
    } else if (mood === 3) {
      star(ctx, x, y, 26);
    } else {
      ctx.ellipse(x, y, 17, 23, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'white';
      ctx.beginPath();
      ctx.arc(x + 6, y - 8, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ink;
    }
  }
  ctx.fillStyle = blush;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(256 + side * 108, y + 40, 26, 15, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  if (mood === 1) {
    ctx.fillStyle = ink;
    ctx.ellipse(256, y + 58, 16, 20, 0, 0, Math.PI * 2); // wow
    ctx.fill();
  } else {
    ctx.arc(256, y + 34, 30, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();
  }
}

function caption(ctx: CanvasRenderingContext2D, text: string, ink: string) {
  let size = 52;
  ctx.font = `600 ${size}px 'IBM Plex Sans', system-ui, sans-serif`;
  while (ctx.measureText(text).width > 400 && size > 24) {
    size -= 2;
    ctx.font = `600 ${size}px 'IBM Plex Sans', system-ui, sans-serif`;
  }
  const width = Math.min(ctx.measureText(text).width, 400) + 48;
  ctx.fillStyle = 'white';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(256 - width / 2, 404, width, size + 36, 28);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 404 + (size + 36) / 2 + 2, 400);
}

// Transparent 512×512 with the white sticker edge messaging apps use
export function drawSticker(style: Style, colours: Rgb[], text: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  const seed = seedOf(colours);
  const { fill, accent } = palette(style, colours as [Rgb, Rgb, Rgb]);
  const dark = isDark(fill[0]);
  const ink = dark ? 'white' : '#2a2233';
  const comic = style === 'comic';
  const shape = () => (comic ? speech(ctx) : blob(ctx, seed, 256, 230, 178));

  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  shape();
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 34;
  ctx.stroke();
  ctx.shadowColor = 'transparent';

  const gradient = ctx.createLinearGradient(80, 60, 430, 420);
  gradient.addColorStop(0, css(comic ? [255, 255, 255] : fill[0]));
  gradient.addColorStop(1, css(comic ? [255, 250, 235] : fill[1]));
  shape();
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.save();
  ctx.clip();
  if (comic || style === 'glitter') {
    for (let i = 0; i < 160; i++) {
      const s = hash(`${seed}:${i}`);
      ctx.fillStyle = css(colours[s % 3]!, comic ? 0.35 : 0.8);
      ctx.beginPath();
      ctx.arc(60 + (s % 400), 50 + ((s >> 9) % 380), comic ? 7 : 2 + (s % 5), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (style === 'midnight') {
    for (let i = 0; i < 14; i++) {
      const s = hash(`${seed}*${i}`);
      ctx.fillStyle = css(colours[i % 3]!, 0.9);
      star(ctx, 90 + (s % 330), 70 + ((s >> 9) % 120), 5 + (s % 8));
    }
    ctx.fillStyle = css(accent);
    ctx.beginPath();
    ctx.arc(372, 110, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = css(fill[0]);
    ctx.beginPath();
    ctx.arc(388, 98, 30, 0, Math.PI * 2); // the moon's bite
    ctx.fill();
  }
  if (style === 'sunset') {
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    for (let i = 0; i < 4; i++) ctx.fillRect(60, 300 + i * 26, 400, 10);
  }
  ctx.restore();

  shape();
  if (style === 'retro' || comic) {
    ctx.strokeStyle = '#2a2233';
    ctx.lineWidth = 9;
    ctx.stroke();
  } else if (style === 'neon') {
    ctx.shadowColor = css(accent);
    ctx.shadowBlur = 28;
    ctx.strokeStyle = css(accent);
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.shadowColor = 'transparent';
  }

  face(ctx, seed, comic ? '#2a2233' : ink, css(accent, dark ? 0.75 : 0.55), comic ? 190 : 225);
  if (text.trim()) caption(ctx, text.trim(), '#2a2233');
  return canvas;
}
