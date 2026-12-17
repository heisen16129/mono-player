import { MAX_PENDING_PAGE_REQUESTS } from '../../plugins/connection/requestLimits';
import type { RemoteEventPush } from '../../../packages/plugin-contracts/src/remote-event-push';
import { HOST_API_VERSION, hostResponseCode, isHostErrorCode, type HostRequest, type HostError } from '../../../packages/plugin-contracts/src/index';
import { createPageEvents,type PageEventSession } from './configEvents';

const RECENT_LEGACY_REQUESTS = 4096;

const publicMessages: Record<HostError['code'],string> = {
  CANCELLED:'Plugin request was cancelled',
  INVALID_ARGUMENT:'Invalid plugin request', UNSUPPORTED:'Unsupported host API',
  PERMISSION_DENIED:'Plugin permission denied', NOT_FOUND:'Host method not found',
  CONFLICT:'Plugin request conflicts with current state', PLUGIN_DISABLED:'Plugin instance has stopped',
  SERVICE_UNAVAILABLE:'Host service is unavailable', INTERNAL:'Plugin request failed',
};

interface PageSession extends PageEventSession {
  lyricsSnapshots?: boolean;
  nativeAnchorUpdates?: boolean;
  watchStartupConfirm?(confirm: () => void): () => void;
  watchRemoteEvents?(listener:(frame:RemoteEventPush)=>void):Promise<()=>void>;
  isCurrent(): boolean;
  dispatch(request: HostRequest): Promise<unknown>;
  cancel?(requestId:string):Promise<void>;
  close(): Promise<void>;
}

function request(value: unknown): HostRequest | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).sort().join(',') !== 'apiVersion,method,params,requestId'
      || input.apiVersion !== HOST_API_VERSION
      || typeof input.requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId)
      || typeof input.method !== 'string' || !/^[a-z][a-zA-Z0-9.]{0,127}$/.test(input.method)) return;
  try {
    //if (new TextEncoder().encode(JSON.stringify(input)).byteLength > 64 * 1024) return;
  } catch { return; }
  return input as unknown as HostRequest;
}

/** Call only after a verified package page's load event. Never pass session tokens. */
export function connectPage(frame: HTMLIFrameElement, expectedUrl: string, session: PageSession): () => void {
  if (!frame.hasAttribute('sandbox') || !frame.sandbox.contains('allow-scripts')
      || frame.sandbox.contains('allow-same-origin') || frame.hasAttribute('srcdoc')
      || frame.src !== new URL(expectedUrl, frame.ownerDocument.baseURI).href || !session.isCurrent()) {
    throw new Error('Page does not match its isolated activation');
  }
  const target = frame.contentWindow;
  if (!target) throw new Error('Plugin page is unavailable');
  const channel = new MessageChannel();
  // The bundled SDK sends page-N on this ordered port. Only custom clients
  // with nonstandard IDs need a bounded recent replay window.
  let lastPageSequence = 0;
  const recentLegacy = new Set<string>();
  let closed = false;
  let pending = 0;
  let snapshotPending = false;
  let removeRemote:(()=>void)|undefined;
  let remoteReady:Promise<void>|undefined;
  const active = new Map<string,{method:string;cancelled:boolean}>();
  const dispose = () => {
    if (closed) return;
    closed = true;
    events.stop();
    unwatchStartupConfirm?.();
    removeRemote?.();
    frame.removeEventListener('load', dispose);
    try { channel.port1.postMessage({type:'mono.host.closed',apiVersion:HOST_API_VERSION}); } catch { /* Peer is gone. */ }
    channel.port1.close();
    void session.close().catch(() => console.warn('Page connection cleanup failed'));
  };
  const send = (value: unknown) => {
    if (!closed && session.isCurrent()) channel.port1.postMessage(value);
    else dispose();
  };
  const events = createPageEvents(session,send,dispose);
  const unwatchStartupConfirm = session.watchStartupConfirm?.(() =>
    send({ type: 'mono.startup.confirm', apiVersion: HOST_API_VERSION }));
  channel.port1.onmessage = async event => {
    if (closed) return;
    if (!session.isCurrent()) { dispose(); return; }
    if (events.acknowledge(event.data)) return;
    if (event.data?.type === 'mono.host.cancel') {
      const value = event.data;
      if (Object.keys(value).sort().join(',') !== 'apiVersion,requestId,type'
        || value.apiVersion !== HOST_API_VERSION || typeof value.requestId !== 'string') return;
      const call = active.get(value.requestId);
      if (call && ['services.call','services.resources.prepare','services.resources.read'].includes(call.method) && !call.cancelled) {
        call.cancelled = true;
        void session.cancel?.(value.requestId).catch(() => {});
      }
      return;
    }
    if (event.data?.type === 'mono.host.disconnect' && event.data.apiVersion === HOST_API_VERSION
      && Object.keys(event.data).sort().join(',') === 'apiVersion,type') { dispose(); return; }
    const input = request(event.data);
    if (!input) return;
    // Repeated, idempotent geometry for the active shell uses the same bounded live lane as snapshots.
    const snapshot = (session.lyricsSnapshots && ['lyrics.snapshot', 'lyrics.background.snapshot'].includes(input.method))
      || (session.nativeAnchorUpdates && input.method === 'page.nativeSlot.place');
    if (active.has(input.requestId)) return;
    const match = /^page-([1-9][0-9]*)$/.exec(input.requestId);
    const sequence = match ? Number(match[1]) : 0;
    if (Number.isSafeInteger(sequence) && sequence > 0) {
      if (sequence <= lastPageSequence) return;
      lastPageSequence = sequence;
    } else {
      if (recentLegacy.has(input.requestId)) return;
      recentLegacy.add(input.requestId);
      if (recentLegacy.size > RECENT_LEGACY_REQUESTS) {
        const oldest = recentLegacy.values().next().value;
        if (oldest !== undefined) recentLegacy.delete(oldest);
      }
    }
    if (pending >= MAX_PENDING_PAGE_REQUESTS || (snapshot && snapshotPending)) {
      send({ requestId: input.requestId, code: hostResponseCode('CONFLICT'), message: 'Too many pending requests',
        data: null });
      return;
    }
    pending++;
    if (snapshot) snapshotPending = true;
    active.set(input.requestId,{method:input.method,cancelled:false});
    try {
      if(input.method==='services.events.subscribe'){
        remoteReady??=(async()=>{if(!session.watchRemoteEvents)throw {code:'UNSUPPORTED'};const remove=await session.watchRemoteEvents(send);if(closed)remove();else removeRemote=remove;})();
        await remoteReady;
      }
      let data = input.method === 'events.subscribe' || input.method === 'events.unsubscribe'
        ? await events.dispatch(input) : await session.dispatch(input);
      if (input.method === 'host.describe' && data && typeof data === 'object') {
        const description = data as {methods?:unknown};
        if (Array.isArray(description.methods) && ((session.watchConfig && description.methods.includes('config.get'))
          || (session.watchBackground && description.methods.includes('lyrics.background.snapshot'))
          || (session.watchAppearance && description.methods.includes('lyrics.appearance.snapshot'))
          || (session.watchTheme && description.methods.includes('page.theme.snapshot')))) {
          data = {...data,methods:[...description.methods,'events.subscribe','events.unsubscribe']};
        }
      }
      if (input.method === 'host.describe' && data && typeof data === 'object' && session.watchLyrics) {
        const description = data as {methods?: unknown};
        if (Array.isArray(description.methods) && description.methods.includes('lyrics.snapshot')) {
          data = {...data, methods: [...new Set([...description.methods, 'events.subscribe', 'events.unsubscribe', 'lyrics.content.changed'])]};
        }
      }
      send({ requestId: input.requestId, code: 1, message: '操作成功', data: data ?? null });
    } catch (error) {
      // Preserve recognized status codes, never arbitrary exception messages.
      const candidate = error && typeof error === 'object' ? (error as {code?:unknown}).code : undefined;
      const code = isHostErrorCode(candidate) ? candidate : 'INTERNAL';
      const failure: HostError = { code, message: publicMessages[code] };
      const details = error && typeof error === 'object' ? (error as {details?:unknown}).details : undefined;
      if (isHostErrorCode(candidate) && details && typeof details === 'object' && !Array.isArray(details)) failure.details = details as Record<string,unknown>;
      send({ requestId: input.requestId, code: hostResponseCode(failure.code), message: failure.message, data: failure.details ?? null });
    } finally { pending--; if (snapshot) snapshotPending = false; active.delete(input.requestId); }
  };
  frame.addEventListener('load', dispose);
  channel.port1.onmessageerror = dispose;
  channel.port1.start();
  try {
    target.postMessage({ type: 'mono.host.connect', apiVersion: HOST_API_VERSION }, '*', [channel.port2]);
  } catch (error) { dispose(); channel.port2.close(); throw error; }
  return dispose;
}
