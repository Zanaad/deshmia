// The sticker maker on the neutral address (SPEC §17.4, §5.5). Used normally it sends nothing; a
// sticker made with the code word opens her help page, and what she adds is sealed and sent to her pack
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import '../styles/tokens.css';
import './stickers.css';
import { CODE_CHARS, type CreateAlertResponse } from '@deshmia/shared/api-types';
import { API } from '../api.ts';
import { useDoubleEsc } from '../components/QuickExit.tsx';
import { applyLang, LANGS, type Lang } from '../i18n/index.ts';
import { CallButton, Help } from './Help.tsx';
import {
  coloursOfImage,
  coloursOfText,
  type Rgb,
  drawSticker,
  loadPicture,
  MORE_STYLES,
  type Shape,
  SHAPES,
  STYLES,
  type Style,
} from './sticker-art.ts';

// Language from the address only: nothing is saved in her browser
const fromUrl = new URLSearchParams(location.search).get('lang');
const initial: Lang = LANGS.find((code) => code === fromUrl) ?? 'en';
applyLang(initial);

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']; // sealable as intake (SPEC §5.4)
const MAX_BYTES = 20 * 1024 * 1024; // SPEC §5.6
const group = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => CODE_CHARS[n % 30]).join('');
// Her browser names the pack; it is shown in every mode, so sending looks no different
const newPackCode = () => `${group()}-${group()}`;
// The code word ASTRA gives her, in each language (SPEC §17.4); capitals don't matter
const CODE_WORDS = ['lavender', 'livando', 'лаванда', 'lavanda'];

// Colours for the hero's sample stickers and the style previews before her first sticker
const SAMPLES: [Style, Rgb[], string][] = [
  [
    'bubble',
    [
      [255, 122, 162],
      [255, 196, 87],
      [124, 196, 255],
    ],
    'hi!',
  ],
  [
    'retro',
    [
      [110, 231, 183],
      [124, 196, 255],
      [255, 209, 102],
    ],
    'mood',
  ],
  [
    'glitter',
    [
      [139, 92, 246],
      [255, 122, 162],
      [255, 209, 102],
    ],
    'lol',
  ],
];
const DEMO: Rgb[] = [
  [255, 140, 170],
  [255, 190, 120],
  [140, 180, 255],
];

// local: made here only. waiting → sending → sent, after the code word. held: never sent (invariant 12)
type Status = 'local' | 'waiting' | 'sending' | 'sent' | 'failed' | 'held';
interface Item {
  id: number;
  file?: File;
  url?: string;
  picture?: ImageBitmap;
  colours: Rgb[];
  caption: string;
  status: Status;
}

// Back to an empty sticker maker: no state survives, no history entry is added
const reset = () => location.replace(location.pathname + location.search);

function Stickers() {
  const { t } = useTranslation();
  const [lang, setLang] = useState<Lang>(initial);
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<number>();
  const [style, setStyle] = useState<Style>('bubble');
  const [shape, setShape] = useState<Shape>('blob');
  // After the code word: her help page is open and what she adds is sent
  const [secret, setSecret] = useState(false);
  const [pack] = useState(newPackCode);
  // undefined: not asked yet; true: nothing sexual with anyone under 18
  const [safeToSend, setSafeToSend] = useState<boolean>();
  const [stopped, setStopped] = useState(false);
  const [more, setMore] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [sendError, setSendError] = useState<string>();
  const [fontsReady, setFontsReady] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  const stage = useRef<HTMLElement>(null);
  const [toast, setToast] = useState<string>();
  const toastTimer = useRef(0);
  const flash = (text: string) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(undefined), 2500);
  };
  useDoubleEsc(reset);

  useEffect(() => {
    void document.fonts.load("600 52px 'IBM Plex Sans'").finally(() => setFontsReady(true));
  }, []);

  // Ctrl+V a screenshot straight in, like any web editor
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.clipboardData?.files.length) void addFiles(e.clipboardData.files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const update = (id: number, change: Partial<Item>) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));
  const add = (item: Omit<Item, 'id' | 'caption' | 'status'>) => {
    const id = nextId.current++;
    setItems((list) => [
      ...list,
      { ...item, id, caption: '', status: secret ? 'waiting' : 'local' },
    ]);
    // On a phone the preview may be above the screen: bring the new sticker into view
    requestAnimationFrame(() =>
      stage.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
    );
    setSelected(id);
  };

  const packHeaders = { 'X-Pack': pack };

  // One send at a time, so her first send opens the pack before the next one arrives
  useEffect(() => {
    if (!secret || items.some((i) => i.status === 'sending')) return;
    const next = items.find((i) => i.status === 'waiting' && (i.url || safeToSend));
    if (!next) return;
    update(next.id, { status: 'sending' });
    const request = next.file
      ? { headers: { 'Content-Type': next.file.type }, body: next.file }
      : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: next.url }),
        };
    void fetch(`${API}/client/uploads/${next.file ? 'file' : 'link'}`, {
      method: 'POST',
      credentials: 'omit',
      headers: { ...packHeaders, ...request.headers },
      body: request.body,
    })
      .then((res) => {
        update(next.id, { status: res.ok ? 'sent' : 'failed' });
        if (res.status === 429) setSendError('errors.rateLimited');
      })
      .catch(() => update(next.id, { status: 'failed' }));
  }, [items, secret, safeToSend]);

  function pickStyle(next: Style) {
    setStyle(next);
    setMore(false);
  }

  // "Make sticker": with the code word her whole pack goes to ASTRA and her help page opens
  function makeSticker() {
    if (!current) return;
    if (!CODE_WORDS.includes(current.caption.trim().toLowerCase()))
      return flash(t('sticker.ready'));
    update(current.id, { caption: '' }); // the word never stays on a sticker
    setSecret(true);
    setItems((list) => list.map((i) => (i.status === 'local' ? { ...i, status: 'waiting' } : i)));
  }

  function answer(showsMinor: boolean) {
    if (showsMinor) {
      setItems((list) =>
        list.map((i) => (i.status === 'waiting' && i.file ? { ...i, status: 'held' } : i)),
      );
      setStopped(true);
    } else setSafeToSend(true);
  }

  async function addFiles(files: FileList | null) {
    setError(undefined);
    for (const file of Array.from(files ?? [])) {
      if (!IMAGE_TYPES.includes(file.type) || file.size === 0 || file.size > MAX_BYTES) {
        setError('sticker.badFile');
        continue;
      }
      const picture = await loadPicture(file).catch(() => undefined);
      if (picture) add({ file, picture, colours: await coloursOfImage(picture) });
      else setError('sticker.badFile');
    }
  }

  function addLink(text: string) {
    setError(undefined);
    let url: URL;
    try {
      // "x.com/…" as people type it: https:// is added
      const typed = text.trim();
      url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`);
      if (!/^https?:$/.test(url.protocol)) throw new Error();
    } catch {
      return setError('sticker.badLink');
    }
    add({ url: url.href, colours: coloursOfText(url.href) });
    setLinkOpen(false);
  }

  // The danger alert goes at once; her location follows only if she allows it (SPEC §5.6)
  function alertAstra() {
    void fetch(`${API}/client/alert`, {
      method: 'POST',
      credentials: 'omit',
      headers: { ...packHeaders, 'Content-Type': 'application/json' },
      body: '{}',
    })
      .then((res) => (res.ok ? (res.json() as Promise<CreateAlertResponse>) : undefined))
      .then((created) => {
        if (!created) return;
        navigator.geolocation?.getCurrentPosition(
          ({ coords }) =>
            void fetch(`${API}/client/alert/${created.id}/location`, {
              method: 'POST',
              credentials: 'omit',
              headers: { ...packHeaders, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                lat: coords.latitude,
                lng: coords.longitude,
                accuracy: coords.accuracy,
              }),
            }).catch(() => undefined),
          () => undefined, // she declined, or no fix: the alert without a location stands
          { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
        );
      })
      .catch(() => undefined);
  }

  function switchTo(code: Lang) {
    applyLang(code);
    history.replaceState(null, '', `?lang=${code}`); // no reload, no request, no history entry
    setLang(code);
  }

  // Data URLs: the page's CSP allows images from data: only. Only a changed sticker is redrawn
  const drawn = useRef(new Map<number, [key: string, url: string]>());
  const art = useMemo(() => {
    const next = new Map<number, [string, string]>();
    for (const i of fontsReady ? items : []) {
      const key = `${style}|${shape}|${i.caption}`;
      const old = drawn.current.get(i.id);
      if (old?.[0] === key) next.set(i.id, old);
      else {
        const canvas = drawSticker(style, shape, i.colours, i.caption, i.picture);
        const webp = canvas.toDataURL('image/webp', 0.92);
        next.set(i.id, [key, webp.startsWith('data:image/webp') ? webp : canvas.toDataURL()]);
      }
    }
    drawn.current = next;
    return new Map([...next].map(([id, [, url]]) => [id, url]));
  }, [items, style, shape, fontsReady]);
  const current = items.find((i) => i.id === selected);
  // Each style previewed on her photo (or in her link's colours), small
  const base = current?.colours ?? DEMO;
  const picture = current?.picture;
  const tiles = useMemo(
    () =>
      new Map(
        fontsReady
          ? [...STYLES, ...MORE_STYLES].map((s) => [
              s,
              drawSticker(s, shape, base, '', picture, 128).toDataURL(),
            ])
          : [],
      ),
    [base, picture, shape, fontsReady],
  );
  const samples = useMemo(
    () =>
      fontsReady ? SAMPLES.map(([s, c, text]) => drawSticker(s, 'blob', c, text).toDataURL()) : [],
    [fontsReady],
  );
  const styleTile = (s: Style, radio: boolean) => (
    <button
      key={s}
      type="button"
      role={radio ? 'radio' : undefined}
      aria-checked={radio ? style === s : undefined}
      className="tile"
      onClick={() => pickStyle(s)}
    >
      {tiles.get(s) && <img src={tiles.get(s)} alt="" width={64} height={64} />}
      <span>{t(`sticker.styles.${s}`)}</span>
    </button>
  );
  const failed = items.filter((i) => i.status === 'failed').length;
  const sent = items.filter((i) => i.status === 'sent').length;
  const busy = items.some((i) => i.status === 'waiting' || i.status === 'sending');
  const asking =
    secret &&
    safeToSend === undefined &&
    !stopped &&
    items.some((i) => i.status === 'waiting' && i.file);

  const shown = current && art.get(current.id);
  const linkForm = (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        addLink(String(new FormData(e.currentTarget).get('link')));
      }}
    >
      <input
        name="link"
        type="text"
        inputMode="url"
        autoComplete="off"
        placeholder="https://"
        required
      />
      <button type="submit">{t('sticker.linkAdd')}</button>
    </form>
  );
  return (
    <div className="stickers">
      <header className="top">
        <span className="logo" aria-hidden>
          ✿
        </span>
        <span className="name">{t('sticker.name')}</span>
        <select
          aria-label={t('safe.language')}
          value={lang}
          onChange={(e) => switchTo(e.target.value as Lang)}
        >
          {LANGS.map((code) => (
            <option key={code} value={code}>
              {t(`languages.${code}`)}
            </option>
          ))}
        </select>
      </header>

      <section className="hero">
        <div>
          <h1>{t('sticker.heroTitle')}</h1>
          <p className="tagline">{t('sticker.tagline')}</p>
        </div>
        <div className="hero-art" aria-hidden>
          {samples.map((src, n) => (
            <img key={n} src={src} alt="" width={160} height={160} />
          ))}
        </div>
      </section>

      <main className="studio">
        <section
          ref={stage}
          className={`stage${dragging ? ' dragging' : ''}`}
          aria-live="polite"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void addFiles(e.dataTransfer.files);
          }}
        >
          {toast && (
            <p className="toast" role="status">
              {toast}
            </p>
          )}
          {shown ? (
            <img src={shown} alt={t('sticker.preview')} width={320} height={320} />
          ) : (
            <button type="button" className="drop" onClick={() => picker.current?.click()}>
              <span className="drop-icon" aria-hidden>
                ＋
              </span>
              <strong>{t('sticker.empty')}</strong>
              <span>{t('sticker.drop')}</span>
            </button>
          )}
        </section>

        <section className="panel">
          <div className="row">
            <button type="button" className="big" onClick={() => picker.current?.click()}>
              {t('sticker.add')}
            </button>
            <button type="button" className="big soft" onClick={() => setLinkOpen((o) => !o)}>
              {t('sticker.link')}
            </button>
          </div>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept={IMAGE_TYPES.join(',')}
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          {linkOpen && linkForm}
          {error && (
            <p className="oops" role="alert">
              {t(error)}
            </p>
          )}

          {current && (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                makeSticker();
              }}
            >
              <label className="field">
                {t('sticker.caption')}
                <input
                  value={current.caption}
                  maxLength={24}
                  autoComplete="off"
                  placeholder={t('sticker.captionPlaceholder')}
                  onChange={(e) => update(current.id, { caption: e.target.value })}
                />
              </label>
              <button type="submit" className="big">
                {t('sticker.linkAdd')}
              </button>
            </form>
          )}

          <p className="label">{t('sticker.style')}</p>
          <div className="tiles" role="radiogroup" aria-label={t('sticker.style')}>
            {[...STYLES, ...((MORE_STYLES as readonly Style[]).includes(style) ? [style] : [])].map(
              (s) => styleTile(s, true),
            )}
            <button type="button" className="tile more-tile" onClick={() => setMore(true)}>
              <span className="more-dots" aria-hidden>
                •••
              </span>
              <span>{t('sticker.more')}</span>
            </button>
          </div>

          <p className="label">{t('sticker.shape')}</p>
          <div className="shapes" role="radiogroup" aria-label={t('sticker.shape')}>
            {SHAPES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={shape === s}
                onClick={() => setShape(s)}
              >
                {t(`sticker.shapes.${s}`)}
              </button>
            ))}
          </div>

          {shown && (
            <>
              <a
                className="big download"
                href={shown}
                download={`sticker-${current.id}.${shown.startsWith('data:image/webp') ? 'webp' : 'png'}`}
              >
                {t('sticker.download')}
              </a>
              <p className="hint">{t('sticker.downloadHint')}</p>
            </>
          )}
        </section>

        <section className="pack">
          <div className="pack-head">
            <h2>
              {t('sticker.pack')} <span className="code">{pack}</span>
            </h2>
            <button type="button" className="soft" onClick={reset}>
              {t('sticker.newPack')}
            </button>
          </div>
          <div className="grid">
            {items.map((i) => (
              <button
                key={i.id}
                type="button"
                className="thumb"
                aria-pressed={i.id === selected}
                onClick={() => setSelected(i.id)}
              >
                {art.get(i.id) && <img src={art.get(i.id)} alt="" width={96} height={96} />}
              </button>
            ))}
            <button
              type="button"
              className="thumb add-thumb"
              aria-label={t('sticker.add')}
              onClick={() => picker.current?.click()}
            >
              ＋
            </button>
          </div>
        </section>
      </main>

      <section className="how">
        {(t('sticker.steps', { returnObjects: true }) as string[]).map((step, n) => (
          <div key={step}>
            <span className="step-no">{n + 1}</span>
            <p>{step}</p>
          </div>
        ))}
      </section>

      {more && (
        <div className="backdrop" onClick={(e) => e.target === e.currentTarget && setMore(false)}>
          <div className="sheet" role="dialog" aria-label={t('sticker.more')}>
            <h2>{t('sticker.more')}</h2>
            <div className="tiles">{MORE_STYLES.map((s) => styleTile(s, false))}</div>
            <button type="button" className="big" onClick={() => setMore(false)}>
              {t('sticker.close')}
            </button>
          </div>
        </div>
      )}
      {/* Her help page (SPEC §17.4): clear, not disguised; she opened it on purpose */}
      {secret && (
        <div className="backdrop">
          <div className="sheet help-page" role="dialog" aria-labelledby="help-title">
            {/* An X as well as Esc twice: phones have no Esc key */}
            <div className="help-head">
              <h2 id="help-title">{t('sticker.secret.title')}</h2>
              <button
                type="button"
                className="close-x"
                aria-label={t('sticker.secret.back')}
                onClick={reset}
              >
                ✕
              </button>
            </div>
            {asking && (
              <div className="ask" role="alert">
                <p>{t('sticker.secret.under18')}</p>
                <div className="row">
                  <button type="button" onClick={() => answer(true)}>
                    {t('common.yes')}
                  </button>
                  <button type="button" className="big" onClick={() => answer(false)}>
                    {t('common.no')}
                  </button>
                </div>
              </div>
            )}
            {stopped && (
              <div className="ask" role="alert">
                <p>{t('sticker.secret.under18Stop')}</p>
                <button type="button" onClick={() => setStopped(false)}>
                  {t('sticker.close')}
                </button>
              </div>
            )}
            <section className="secret" aria-live="polite">
              <p className="status">
                {busy && !asking
                  ? t('sticker.secret.sending')
                  : sent > 0
                    ? t('sticker.secret.sent', { count: sent })
                    : t('sticker.secret.intro')}
              </p>
              {(failed > 0 || sendError) && (
                <p className="oops">
                  {t(sendError ?? 'sticker.secret.failed')}{' '}
                  {failed > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setItems((list) =>
                          list.map((i) =>
                            i.status === 'failed' ? { ...i, status: 'waiting' } : i,
                          ),
                        )
                      }
                    >
                      {t('sticker.secret.retry')}
                    </button>
                  )}
                </p>
              )}
              <p>
                {t('sticker.secret.caseNo')} <strong className="code">{pack}</strong>
                <br />
                <span className="hint">{t('sticker.secret.caseNote')}</span>
              </p>
              <CallButton onCall={alertAstra} />
            </section>
            <h3>{t('sticker.secret.more')}</h3>
            <div className="row">
              <button type="button" className="big" onClick={() => picker.current?.click()}>
                {t('sticker.add')}
              </button>
              <button type="button" className="big soft" onClick={() => setLinkOpen((o) => !o)}>
                {t('sticker.link')}
              </button>
            </div>
            {linkOpen && linkForm}
            {error && (
              <p className="oops" role="alert">
                {t(error)}
              </p>
            )}
            <h3>{t('sticker.secret.advice')}</h3>
            <Help />
            <button type="button" className="big soft" onClick={reset}>
              {t('sticker.secret.back')}
            </button>
          </div>
        </div>
      )}
      <footer className="hint">{t('sticker.footer')}</footer>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Stickers />
  </StrictMode>,
);
