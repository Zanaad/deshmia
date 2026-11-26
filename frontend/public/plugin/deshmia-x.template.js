// deshmia-x TLSN plugin (SPEC §6): proves one X post. The console replaces the __PLACEHOLDERS__ (§6.2)
const POST_URL = __POST_URL__;
const VERIFIER_URL = __VERIFIER_URL__;
const PROXY_URL = __PROXY_URL__;
const X_HOST = __X_HOST__;
const POST_ID = POST_URL.split('/status/')[1];
// TweetResultByRestId returns only this post (~6 KB); its query ID comes from X's web app (x-post-notes.md)
const PATH = '/i/api/graphql/U8lc5aomF5krJzZ9vJ9wxg/TweetResultByRestId';

const config = {
  name: 'Dëshmia',
  description: 'Seals one X post for ASTRA.',
  requests: [
    { method: 'GET', host: X_HOST, pathname: PATH, verifierUrl: VERIFIER_URL, proxyUrl: PROXY_URL },
  ],
  urls: ['https://x.com/*'],
};

// The post page's own GraphQL call carries the session headers and X's current feature flags
const AUTH = ['Cookie', 'x-csrf-token', 'authorization'];
// Only the two session cookies X needs: TLSNotary caps the request at 4 KB
const sessionCookies = (c) =>
  c
    .split('; ')
    .filter((kv) => /^(auth_token|ct0)=/.test(kv))
    .join('; ');
const param = (url, name) => (new RegExp(`[?&]${name}=([^&]*)`).exec(url) || [])[1];

function main() {
  const captured = useState('captured', null);
  const pending = useState('pending', false);
  if (!captured) {
    const [page] = useHeaders((hs) =>
      hs.filter((h) => /\/i\/api\/graphql\/[^/]+\/(TweetDetail|TweetResultByRestId)\?/.test(h.url)),
    );
    const header = (name) =>
      page && page.requestHeaders.find((h) => h.name.toLowerCase() === name.toLowerCase());
    if (page && AUTH.every((n) => header(n) && header(n).value)) {
      const headers = {};
      for (const n of AUTH) headers[n] = header(n).value;
      headers.Cookie = sessionCookies(headers.Cookie);
      setState('captured', {
        headers,
        features: param(page.url, 'features'),
      });
    }
  }
  useEffect(() => {
    openWindow(`https://x.com/i/status/${POST_ID}`); // twitter.com links open on x.com too
  }, []);

  const panel = {
    position: 'fixed',
    bottom: '16px',
    right: '16px',
    width: '280px',
    zIndex: '999999',
    padding: '16px',
    borderRadius: '8px',
    background: '#fff',
    color: '#1a2a44',
    boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
    fontFamily: 'sans-serif',
    fontSize: '14px',
  };
  return div({ style: panel }, [
    div({ style: { fontWeight: '600', marginBottom: '8px' } }, ['Dëshmia']),
    captured
      ? button(
          {
            onclick: 'onClick',
            style: {
              width: '100%',
              padding: '10px',
              border: 'none',
              borderRadius: '6px',
              background: '#1f4fa3',
              color: '#fff',
              fontWeight: '600',
              opacity: pending ? '0.5' : '1',
            },
          },
          [pending ? 'Duke vulosur… / Sealing…' : 'Vulos postimin / Seal this post'],
        )
      : div({}, ['Hyni në X dhe hapni postimin. / Log in to X and open the post.']),
  ]);
}

async function onClick() {
  const captured = useState('captured', null);
  if (!captured || useState('pending', false)) return;
  setState('pending', true);
  const variables = JSON.stringify({
    tweetId: POST_ID,
    withCommunity: false,
    includePromotedContent: false,
    withVoice: false,
  });
  let url = `https://${X_HOST}${PATH}?variables=${encodeURIComponent(variables)}`;
  if (captured.features) url += `&features=${captured.features}`;

  const resp = await prove(
    {
      url,
      method: 'GET',
      headers: {
        ...captured.headers,
        Host: X_HOST,
        'Accept-Encoding': 'identity',
        Connection: 'close',
      },
    },
    {
      verifierUrl: VERIFIER_URL,
      proxyUrl: PROXY_URL,
      maxRecvData: 16384,
      maxSentData: 4096, // above this TLSNotary's MPC runs out of streams
      // Never a handler for Cookie, authorization or x-csrf-token, and no HASH (CLAUDE.md invariant 1)
      handlers: [
        { type: 'SENT', part: 'START_LINE', action: 'REVEAL' },
        { type: 'SENT', part: 'HEADERS', action: 'REVEAL', params: { key: 'host' } },
        { type: 'RECV', part: 'START_LINE', action: 'REVEAL' },
        ...['date', 'content-type', 'content-length', 'transfer-encoding'].map((key) => ({
          type: 'RECV',
          part: 'HEADERS',
          action: 'REVEAL',
          params: { key },
        })),
        { type: 'RECV', part: 'BODY', action: 'REVEAL' },
      ],
    },
  );
  doneWithOverlay(JSON.stringify(resp));
}

export default { main, onClick, config };
