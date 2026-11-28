// The sticker maker on the neutral address (SPEC §17.4, §5.5). Used normally it sends nothing; the
// Midnight style is her secret switch: from then on, what she adds is sealed and sent to her pack
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/600.css';
import '../styles/tokens.css';
import './stickers.css';
import { CODE_CHARS, PACK_CODE, type CreateAlertResponse } from '@deshmia/shared/api-types';
import { API } from '../api.ts';
import { useDoubleEsc } from '../components/QuickExit.tsx';
import { applyLang, LANGS, type Lang } from '../i18n/index.ts';
import { CallButton, Help } from './Help.tsx';
import {
  coloursOfImage,
  coloursOfText,
  drawSticker,
  MORE_STYLES,
  STYLES,
  type Rgb,
  type Style,
} from './sticker-art.ts';

// Language from the address only: nothing is saved in her browser
const fromUrl = new URLSearchParams(location.search).get('lang');
const initial: Lang = LANGS.find((code) => code === fromUrl) ?? 'sq';
applyLang(initial);

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']; // sealable as intake (SPEC §5.4)
const MAX_BYTES = 20 * 1024 * 1024; // SPEC §5.6
const group = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => CODE_CHARS[n % 30]).join('');
// Her browser names the pack; it is shown in every mode, so Midnight looks no different
const newPackCode = () => `${group()}-${group()}`;

// local: made here only. waiting → sending → sent, in Midnight. held: never sent (invariant 12)
type Status = 'local' | 'waiting' | 'sending' | 'sent' | 'failed' | 'held';
interface Item {
  id: number;
  file?: File;
  url?: string;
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
  const [secret, setSecret] = useState(false);
  const [pack, setPack] = useState({ code: newPackCode(), typed: false });
  // undefined: not asked yet; true: nothing sexual with anyone under 18
  const [safeToSend, setSafeToSend] = useState<boolean>();
  const [stopped, setStopped] = useState(false);
  const [more, setMore] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [error, setError] = useState<string>();
  // Sending problems show only in the hidden panel, never on the main screen
  const [sendError, setSendError] = useState<string>();
  const [fontsReady, setFontsReady] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  useDoubleEsc(reset);

  useEffect(() => {
    void document.fonts.load("600 52px 'IBM Plex Sans'").finally(() => setFontsReady(true));
  }, []);

  const update = (id: number, change: Partial<Item>) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));
  const add = (item: Omit<Item, 'id' | 'caption' | 'status'>) => {
    const id = nextId.current++;
    setItems((list) => [
      ...list,
      { ...item, id, caption: '', status: secret ? 'waiting' : 'local' },
    ]);
    setSelected(id);
  };

  const packHeaders = (): Record<string, string> => ({
    'X-Pack': pack.code,
    ...(pack.typed ? {} : { 'X-Pack-New': '1' }),
  });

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
      headers: { ...packHeaders(), ...request.headers },
      body: request.body,
    })
      .then((res) => {
        update(next.id, { status: res.ok ? 'sent' : 'failed' });
        if (res.status === 404) setSendError('sticker.secret.unknownPack');
        else if (res.status === 429) setSendError('errors.rateLimited');
      })
      .catch(() => update(next.id, { status: 'failed' }));
  }, [items, secret, safeToSend, pack]); // packHeaders() reads pack

  function pickStyle(next: Style) {
    setStyle(next);
    setMore(false);
    if (next === 'midnight' && !secret) {
      setSecret(true);
      setItems((list) => list.map((i) => (i.status === 'local' ? { ...i, status: 'waiting' } : i)));
    }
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
      const colours = await coloursOfImage(file).catch(() => undefined);
      if (colours) add({ file, colours });
      else setError('sticker.badFile');
    }
  }

  function addLink(text: string) {
    setError(undefined);
    let url: URL;
    try {
      url = new URL(text.trim());
      if (!/^https?:$/.test(url.protocol)) throw new Error();
    } catch {
      return setError('sticker.badLink');
    }
    add({ url: url.href, colours: coloursOfText(url.href) });
    setLinkOpen(false);
  }

  function joinPack(text: string) {
    const code = text
      .replace(/[\s-]/g, '')
      .toUpperCase()
      .replace(/^(.{4})/, '$1-');
    if (!PACK_CODE.test(code)) return setSendError('sticker.secret.unknownPack');
    setSendError(undefined);
    setPack({ code, typed: true });
    setItems((list) => list.map((i) => (i.status === 'failed' ? { ...i, status: 'waiting' } : i)));
  }

  // The danger alert goes at once; her location follows only if she allows it (SPEC §5.6)
  function alertAstra() {
    void fetch(`${API}/client/alert`, {
      method: 'POST',
      credentials: 'omit',
      headers: { ...packHeaders(), 'Content-Type': 'application/json' },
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
              headers: { ...packHeaders(), 'Content-Type': 'application/json' },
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

  // Data URLs: the page's CSP allows images from data: only
  const art = useMemo(
    () =>
      new Map(
        fontsReady
          ? items.map((i) => {
              const canvas = drawSticker(style, i.colours, i.caption);
              const webp = canvas.toDataURL('image/webp', 0.92);
              return [i.id, webp.startsWith('data:image/webp') ? webp : canvas.toDataURL()];
            })
          : [],
      ),
    [items, style, fontsReady],
  );
  const current = items.find((i) => i.id === selected);
  const failed = items.filter((i) => i.status === 'failed').length;
  const asking =
    secret &&
    safeToSend === undefined &&
    !stopped &&
    items.some((i) => i.status === 'waiting' && i.file);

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

      <main>
        <p className="tagline">{t('sticker.tagline')}</p>
        <section className="stage" aria-live="polite">
          {current && art.get(current.id) ? (
            <img src={art.get(current.id)} alt={t('sticker.preview')} width={256} height={256} />
          ) : (
            <p className="hint">{t('sticker.empty')}</p>
          )}
        </section>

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
        {linkOpen && (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              addLink(String(new FormData(e.currentTarget).get('link')));
            }}
          >
            <input
              name="link"
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="https://"
              required
            />
            <button type="submit">{t('sticker.linkAdd')}</button>
          </form>
        )}
        {error && (
          <p className="oops" role="alert">
            {t(error)}
          </p>
        )}

        {asking && (
          <div className="ask" role="dialog" aria-labelledby="ask18">
            <p id="ask18">{t('sticker.secret.under18')}</p>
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

        {current && (
          <label className="field">
            {t('sticker.caption')}
            <input
              value={current.caption}
              maxLength={24}
              placeholder={t('sticker.captionPlaceholder')}
              onChange={(e) => update(current.id, { caption: e.target.value })}
            />
          </label>
        )}

        <p className="label">{t('sticker.style')}</p>
        <div className="chips" role="radiogroup" aria-label={t('sticker.style')}>
          {[...STYLES, ...((MORE_STYLES as readonly Style[]).includes(style) ? [style] : [])].map(
            (s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={style === s}
                className={`chip chip-${s}`}
                onClick={() => pickStyle(s)}
              >
                {t(`sticker.styles.${s}`)}
              </button>
            ),
          )}
          <button type="button" className="chip" onClick={() => setMore(true)}>
            {t('sticker.more')}
          </button>
        </div>

        {current && art.get(current.id) && (
          <>
            <a
              className="big download"
              href={art.get(current.id)}
              download={`sticker-${current.id}.${art.get(current.id)!.startsWith('data:image/webp') ? 'webp' : 'png'}`}
            >
              {t('sticker.download')}
            </a>
            <p className="hint">{t('sticker.downloadHint')}</p>
          </>
        )}

        <section className="pack">
          <h2>
            {t('sticker.pack')} <span className="code">{pack.code}</span>
          </h2>
          <div className="grid">
            {items.map((i) => (
              <button
                key={i.id}
                type="button"
                className="thumb"
                aria-pressed={i.id === selected}
                onClick={() => setSelected(i.id)}
              >
                {art.get(i.id) && <img src={art.get(i.id)} alt="" width={72} height={72} />}
                {/* The small sign only she knows to look for: it reached ASTRA */}
                {i.status === 'sent' && <span className="moon">☾</span>}
              </button>
            ))}
          </div>
          <button type="button" className="soft" onClick={reset}>
            {t('sticker.newPack')}
          </button>
        </section>
      </main>

      {more && (
        <div className="sheet" role="dialog" aria-label={t('sticker.more')}>
          <div className="chips">
            {MORE_STYLES.map((s) => (
              <button
                key={s}
                type="button"
                className={`chip chip-${s}`}
                onClick={() => pickStyle(s)}
              >
                {t(`sticker.styles.${s}`)}
              </button>
            ))}
          </div>
          {secret && (
            <section className="secret">
              <h2>☾ {t('sticker.secret.title')}</h2>
              <p>{t('sticker.secret.sending')}</p>
              <CallButton onCall={alertAstra} />
              <p>
                {t('sticker.secret.packNo')} <strong className="code">{pack.code}</strong>.{' '}
                {t('sticker.secret.packNote')}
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
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  joinPack(String(new FormData(e.currentTarget).get('pack')));
                }}
              >
                <label className="field">
                  {t('sticker.secret.addTo')}
                  <input name="pack" autoComplete="off" placeholder="7Q4K-92PD" required />
                </label>
                <button type="submit">{t('sticker.secret.addToButton')}</button>
              </form>
              <details>
                <summary>{t('sticker.secret.help')}</summary>
                <Help />
              </details>
            </section>
          )}
          <button type="button" className="big" onClick={() => setMore(false)}>
            {t('sticker.close')}
          </button>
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
