import { HOST_API_VERSION } from '../../../packages/plugin-contracts/src';
import { HostCallError, timeoutValue, type RequestOptions } from '../../plugins/connection/client';
import { createConnectedPageClient, type ConnectedPageClient } from './connection';
export type { ConnectedPageClient } from './connection';

let connection: Promise<ConnectedPageClient> | undefined;

/** Call during page initialization, before the iframe's load event. */
export function connectPageHost(options: RequestOptions = {}): Promise<ConnectedPageClient> {
  if (connection) return connection;
  if (window.parent === window) return Promise.reject(new Error('Isolated page requires its host parent'));
  let timeout: number;
  try { timeout = timeoutValue(options.timeoutMs); }
  catch (error) { return Promise.reject(error); }
  connection = new Promise((resolve,reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener('message',handshake);
      options.signal?.removeEventListener('abort',abort);
    };
    const abort = () => { cleanup(); reject(new DOMException('Connection aborted','AbortError')); };
    const handshake = (event: MessageEvent) => {
      if (event.source !== window.parent || event.data?.type !== 'mono.host.connect') return;
      if (event.data.apiVersion !== HOST_API_VERSION) {
        for (const port of event.ports) port.close();
        cleanup(); reject(new HostCallError('UNSUPPORTED','Unsupported host API')); return;
      }
      if (Object.keys(event.data).sort().join(',') !== 'apiVersion,type' || event.ports.length !== 1) return;
      cleanup();
      const client = createConnectedPageClient(event.ports[0]);
      window.addEventListener('pagehide', () => client.close(), {once:true});
      resolve(client);
    };
    window.addEventListener('message',handshake);
    options.signal?.addEventListener('abort',abort,{once:true});
    if (options.signal?.aborted) { abort(); return; }
    timer = setTimeout(() => { cleanup(); reject(new DOMException('Connection deadline exceeded','TimeoutError')); },timeout);
  });
  void connection.catch(() => { connection = undefined; });
  return connection;
}

