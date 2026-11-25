// Templates the plugin source and calls window.tlsn.execCode (SPEC §6.2); the plugin is M4
import type { CreateMpcTlsCaptureResponse } from '@deshmia/shared/api-types';

declare global {
  interface Window {
    tlsn?: {
      execCode(
        code: string,
        options: { requestId?: string; sessionData?: Record<string, string> },
      ): Promise<unknown>;
    };
  }
}

export async function runPlugin(capture: CreateMpcTlsCaptureResponse, postUrl: string) {
  if (!window.tlsn) throw new Error('capture browser not running');
  const res = await fetch('/plugin/deshmia-x.template.js');
  if (!res.ok) throw new Error('plugin template missing');
  // The proxy URL carries X_API_HOST as its token query (SPEC §6.2)
  const values: Record<string, string> = {
    __POST_URL__: postUrl,
    __VERIFIER_URL__: capture.verifierUrl,
    __PROXY_URL__: capture.proxyUrl,
    __X_HOST__: new URL(capture.proxyUrl).searchParams.get('token') ?? '',
  };
  const code = (await res.text()).replace(/__(POST_URL|VERIFIER_URL|PROXY_URL|X_HOST)__/g, (p) =>
    JSON.stringify(values[p]),
  );
  return window.tlsn.execCode(code, {
    requestId: capture.captureId,
    sessionData: { captureToken: capture.token },
  });
}
