import { API_BASE_URL } from '@/lib/api';
import { authenticationSession } from '@/lib/authentication-session';

import { PluginSocketError, PluginSocketOptions } from '../sdk/web';

export const pluginSocket = {
  open({
    pluginId,
    path,
    options,
  }: {
    pluginId: string;
    path: string;
    options?: PluginSocketOptions;
  }): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const token = authenticationSession.getToken();
      if (token === null) {
        reject(socketError({ message: 'Not signed in', closeCode: 4401 }));
        return;
      }
      const ws = new WebSocket(socketUrl({ pluginId, path, options }));
      ws.binaryType = options?.binaryType ?? 'arraybuffer';
      const timer = setTimeout(() => {
        detach();
        ws.close(4408, 'Handshake timeout');
        reject(socketError({ message: 'Handshake timeout', closeCode: 4408 }));
      }, options?.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      const onOpen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };
      const onMessage = (event: MessageEvent) => {
        if (typeof event.data !== 'string' || !isReady({ text: event.data })) {
          return;
        }
        clearTimeout(timer);
        detach();
        resolve(ws);
      };
      const onClose = (event: CloseEvent) => {
        clearTimeout(timer);
        detach();
        reject(
          socketError({
            message:
              event.reason.length > 0 ? event.reason : 'Connection closed',
            closeCode: event.code,
          }),
        );
      };
      const detach = () => {
        ws.removeEventListener('open', onOpen);
        ws.removeEventListener('message', onMessage);
        ws.removeEventListener('close', onClose);
      };
      ws.addEventListener('open', onOpen);
      ws.addEventListener('message', onMessage);
      ws.addEventListener('close', onClose);
    });
  },
};

function socketUrl({
  pluginId,
  path,
  options,
}: {
  pluginId: string;
  path: string;
  options?: PluginSocketOptions;
}): string {
  const base = API_BASE_URL.replace(/^http/, 'ws');
  const query = new URLSearchParams(options?.query ?? {}).toString();
  const suffix = query.length > 0 ? `?${query}` : '';
  return `${base}/api/v1/plugins/${pluginId}${path}${suffix}`;
}

function isReady({ text }: { text: string }): boolean {
  try {
    const value: unknown = JSON.parse(text);
    return (
      typeof value === 'object' &&
      value !== null &&
      'type' in value &&
      value.type === 'ready'
    );
  } catch {
    return false;
  }
}

function socketError({
  message,
  closeCode,
}: {
  message: string;
  closeCode: number;
}): PluginSocketError {
  return Object.assign(new Error(message), { closeCode });
}

const DEFAULT_TIMEOUT_MS = 15_000;
