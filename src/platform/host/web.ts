import controlOperations from '../../../packages/plugin-contracts/src/web-host-operations.json';
import { hostErrorFromResponseCode, type ApiResponse } from '../../../packages/plugin-contracts/src';
import { WEB_HOST_BASE, type WebRuntimeInfo, type WebPageLease } from '../../../packages/plugin-contracts/src/web-host';
import type { RemoteEventPush } from '../../../packages/plugin-contracts/src/remote-event-push';
import { HostCallError } from '../../plugins/connection/client';
import type { HostClient, HostConnectionStatus } from './types';
import { createRetryWaiter, retryDelay } from './web/retry';

interface WebOptions {
  fetch?: typeof fetch;
  socket?: (url: string) => WebSocket;
  location?: Pick<Location, 'href' | 'hash'>;
  replaceUrl?: (url: string) => void;
}
interface Credentials { csrf: string; page: string }
interface ActiveConnection extends Credentials { socket: WebSocket; generation: number; abort: AbortController }
class ConnectionProtocolError extends Error {}

export function createWebHostClient(options: WebOptions = {}): HostClient {
  const request = options.fetch ?? globalThis.fetch.bind(globalThis);
  const socketFactory = options.socket ?? (url => new WebSocket(url));
  const listeners = new Set<(status: HostConnectionStatus) => void>();
  const receivers = new Map<string, Set<(frame: RemoteEventPush) => void>>();
  let status: HostConnectionStatus = { state: 'connecting', message: '正在连接 Mono 服务…', generation: 0, attempt: 0 };
  let active: ActiveConnection | undefined;
  let pendingSocket: WebSocket | undefined;
  let generation = 0;
  let everConnected = false;
  let stopped = false;
  let suspended = false;
  let terminalError: Error | undefined;
  let loop: Promise<void> | undefined;
  const retryWaiter = createRetryWaiter();
  let launchToken: string | undefined;
  let launchTokenRead = false;
  let initialResolve!: () => void;
  let initialReject!: (error: unknown) => void;
  const initialConnection = new Promise<void>((resolve, reject) => { initialResolve = resolve; initialReject = reject; });
  void initialConnection.catch(() => {});
  const capabilities = Object.freeze({ nativeWindows: false, systemFonts: false });
  const profileKey = 'mono.web.profile';
  let runningProfile: string | undefined;

  async function profileStatus() {
    const names = await call<string[]>('profile/list', {});
    const saved = globalThis.localStorage.getItem(profileKey) ?? 'all';
    const selected = names.includes(saved) ? saved : 'all';
    return { names, selected, current: runningProfile ?? selected };
  }

  function update(next: HostConnectionStatus) {
    status = next;
    for (const listener of [...listeners]) listener(status);
  }
  function errorMessage(error: unknown) { return error instanceof Error ? error.message : '未连接 Mono 服务'; }
  function failProtocol(message: string): never { throw new ConnectionProtocolError(message); }
  function assertRunning() {
    if (stopped || suspended) throw new HostCallError('SERVICE_UNAVAILABLE', 'Web 页面已暂停连接');
  }

  async function json<T>(path: string, params?: unknown, credentials: Credentials & { signal?: AbortSignal } = { csrf: active?.csrf ?? '', page: active?.page ?? '' }, readBytes?: (response: Response) => Promise<T>): Promise<T> {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
    const abortForConnection = () => controller.abort();
    if (credentials.signal?.aborted) abortForConnection();
    else credentials.signal?.addEventListener('abort', abortForConnection, { once: true });
    try {
      const response = await request(`${WEB_HOST_BASE}/${path}`, {
        method: params === undefined ? 'GET' : 'POST', credentials: 'same-origin', signal: controller.signal,
        headers: { ...(params === undefined ? {} : { 'Content-Type': 'application/json' }), ...(credentials.csrf ? { 'X-Mono-Csrf': credentials.csrf } : {}), ...(credentials.page ? { 'X-Mono-Page': credentials.page } : {}) },
        ...(params === undefined ? {} : { body: JSON.stringify(params) }),
      });
      if (response.status >= 500) throw new HostCallError('SERVICE_UNAVAILABLE', `Mono 服务暂不可用（HTTP ${response.status}）`);
      if (readBytes && response.ok && response.headers.get('content-type') === 'application/octet-stream') {
        return await readBytes(response);
      }
      if (!response.headers.get('content-type')?.includes('application/json')) failProtocol('Mono 服务响应格式无效，请刷新或更新宿主');
      const value = await response.json() as ApiResponse<T>;
      if (!value || typeof value.code !== 'number' || typeof value.message !== 'string' || !('data' in value)) failProtocol('Mono 服务响应格式无效，请刷新或更新宿主');
      if (value.code !== 1) throw new HostCallError(hostErrorFromResponseCode(value.code) ?? 'INTERNAL', value.message, value.data ?? undefined);
      if (!response.ok) throw new HostCallError('SERVICE_UNAVAILABLE', 'Mono 服务的 HTTP 状态与成功响应不一致');
      if (readBytes) failProtocol('Mono Client resource did not return a binary body');
      return value.data as T;
    } catch (error) {
      if (credentials.signal?.aborted) throw new HostCallError('SERVICE_UNAVAILABLE', '连接已断开，请在恢复后重新读取状态');
      throw error;
    } finally { clearTimeout(timer); credentials.signal?.removeEventListener('abort', abortForConnection); }
  }

  async function connectOnce() {
    const location = options.location ?? window.location;
    if (!launchTokenRead) {
      launchTokenRead = true;
      const fragment = new URLSearchParams(location.hash.slice(1));
      launchToken = fragment.get('mono-connect') ?? undefined;
      if (launchToken) {
        const clean = new URL(location.href); fragment.delete('mono-connect'); clean.hash = fragment.toString();
        (options.replaceUrl ?? (url => history.replaceState(null, '', url)))(clean.href);
      }
    }
    if (launchToken) {
      await json('auth/exchange', { token: launchToken }, { csrf: '', page: '' });
      launchToken = undefined;
    }
    assertRunning();
    const runtime = await json<WebRuntimeInfo>('runtime', undefined, { csrf: '', page: '' });
    assertRunning();
    if (runtime.apiVersion !== 2 || runtime.webVersion !== 1) failProtocol('Mono 前后端版本不匹配，请更新后重新加载');
    const lease = await json<WebPageLease>('page', {}, { csrf: runtime.csrf, page: '' });
    assertRunning();
    const address = new URL(`${WEB_HOST_BASE}/events`, location.href);
    address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
    address.searchParams.set('page', lease.page);
    const transport = socketFactory(address.href);
    pendingSocket = transport;
    let opened = false;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        if (!opened) { transport.close(); finish(new Error('Mono 事件连接超时')); }
      }, 15000);
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true; clearTimeout(timeout);
        if (error) reject(error); else resolve();
      };
      transport.onopen = () => {
        if (stopped || suspended) { transport.close(); finish(new Error('Web 页面已暂停连接')); return; }
        opened = true;
        pendingSocket = undefined;
        generation++;
        active = { csrf: runtime.csrf, page: lease.page, socket: transport, generation, abort: new AbortController() };
        everConnected = true;
        update({ state: 'connected', message: '已连接 Mono 服务', generation, attempt: 0 });
        finish();
      };
      transport.onerror = () => {
        if (!opened) finish(new Error('无法连接 Mono 事件通道'));
        else if (active?.socket === transport) transport.close();
      };
      transport.onclose = () => {
        if (pendingSocket === transport) pendingSocket = undefined;
        if (!opened) { finish(new Error('Mono 事件连接已断开')); return; }
        if (active?.socket !== transport) return;
        active.abort.abort();
        active = undefined;
        receivers.clear();
        if (!stopped && !suspended) {
          update({ state: 'reconnecting', message: '与 Mono 服务的连接已断开，正在尝试恢复…', generation, attempt: 0 });
          startRecovery();
        }
      };
      transport.onmessage = event => {
        if (active?.socket !== transport) return;
        let frame: RemoteEventPush;
        try { frame = JSON.parse(String(event.data)); } catch { stopForProtocolError(transport, 'Mono 事件协议无效，请刷新或更新宿主'); return; }
        if (!frame || !['mono.remote.event', 'mono.remote.event-end'].includes(frame.type) || typeof frame.session !== 'string') { stopForProtocolError(transport, 'Mono 事件协议无效，请刷新或更新宿主'); return; }
        for (const listener of [...(receivers.get(frame.session) ?? [])]) listener(frame);
      };
    });
  }

  function terminal(error: unknown): boolean {
    return error instanceof ConnectionProtocolError || error instanceof HostCallError && error.code === 'PERMISSION_DENIED';
  }
  function stopForProtocolError(transport: WebSocket, message: string) {
    if (active?.socket !== transport) return;
    terminalError = new ConnectionProtocolError(message);
    active.abort.abort();
    active = undefined;
    receivers.clear();
    update({ state: 'unavailable', message, generation, attempt: status.attempt ?? 0 });
    transport.close();
  }
  function startRecovery() {
    if (loop || stopped || suspended || active || terminalError) return;
    loop = (async () => {
      let attempt = 0;
      while (!stopped && !suspended && !active && !terminalError) {
        attempt++;
        update({ state: everConnected ? 'reconnecting' : 'connecting', message: everConnected ? '正在重新连接 Mono 服务…' : '正在连接 Mono 服务…', generation, attempt });
        try {
          await connectOnce();
          initialResolve();
          return;
        } catch (error) {
          if (terminal(error)) {
            terminalError = error instanceof Error ? error : new Error(errorMessage(error));
            const state = error instanceof HostCallError && error.code === 'PERMISSION_DENIED' ? 'unauthorized' : 'unavailable';
            const message = state === 'unauthorized' ? 'Web 授权已失效，请从 Mono 重新打开授权页面' : errorMessage(error);
            update({ state, message, generation, attempt });
            initialReject(terminalError);
            return;
          }
          const delay = retryDelay(attempt);
          update({ state: everConnected ? 'reconnecting' : 'connecting', message: `${errorMessage(error)}；${Math.ceil(delay / 1000)} 秒后重试`, generation, attempt, retryAt: Date.now() + delay });
          await retryWaiter.wait(delay);
        }
      }
    })().finally(() => {
      loop = undefined;
      if (!stopped && !suspended && !active && !terminalError) startRecovery();
    });
  }
  function wakeRetry() { retryWaiter.wake(); }
  function onVisibilityChange() { if (document.visibilityState === 'visible') wakeRetry(); }
  function onPageHide(event: PageTransitionEvent) {
    if (event.persisted) { suspended = true; retryWaiter.wake(); pendingSocket?.close(); active?.abort.abort(); active?.socket.close(); return; }
    stopped = true; retryWaiter.wake(); pendingSocket?.close(); active?.abort.abort(); active?.socket.close();
    update({ state: 'stopped', message: 'Web 页面已关闭', generation, attempt: status.attempt ?? 0 });
  }
  function onPageShow(event: PageTransitionEvent) {
    if (!event.persisted || !suspended) return;
    suspended = false; retryWaiter.wake(); startRecovery();
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', wakeRetry);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  async function ensure() {
    if (active?.socket.readyState === 1) return;
    if (terminalError) throw terminalError;
    if (stopped) throw new HostCallError('SERVICE_UNAVAILABLE', 'Web 页面已关闭');
    if (everConnected) throw new HostCallError('SERVICE_UNAVAILABLE', 'Mono 服务正在重新连接，请稍后重试');
    startRecovery();
    await initialConnection;
  }
  async function call<T>(operation: keyof typeof controlOperations, params: unknown, readBytes?: (response: Response) => Promise<T>): Promise<T> {
    await ensure();
    const connection = active;
    if (!connection || connection.socket.readyState !== 1) throw new HostCallError('SERVICE_UNAVAILABLE', 'Mono 服务正在重新连接，请稍后重试');
    const result = await json<T>(`host/${operation}`, params, { ...connection, signal: connection.abort.signal }, readBytes);
    if (active?.generation !== connection.generation) throw new HostCallError('SERVICE_UNAVAILABLE', '连接已恢复，请重新读取最新状态');
    return result;
  }
  return {
    capabilities,
    get connectionStatus() { return status; },
    onConnectionStatus(listener) { listeners.add(listener); listener(status); return () => { listeners.delete(listener); }; },
    reconnect() { if (stopped || terminalError) return; retryWaiter.wake(); startRecovery(); },
    bootstrap: async scope => {
      if (scope !== 'application') return call('bootstrap', { scope });
      const profile = runningProfile ?? (await profileStatus()).selected;
      const activations = await call<Awaited<ReturnType<HostClient['bootstrap']>>>('bootstrap', { scope, profile });
      runningProfile = profile;
      return activations;
    },
    admitClient: (pluginId, moduleId, packageRevision) => call('client/admit', { pluginId, moduleId, packageRevision }),
    readClientResource: ({ pluginId, instanceId, moduleId, packageRevision }, name) =>
      call('client/read', { pluginId, instanceId, moduleId, packageRevision, name },
        async response => new Uint8Array(await response.arrayBuffer())),
    ready: (pluginId, instanceId) => call('ready', { pluginId, instanceId }),
    waiting: (pluginId, instanceId) => call('waiting', { pluginId, instanceId }),
    stop: (pluginId, instanceId) => call('stop', { pluginId, instanceId }),
    stopped: (pluginId, instanceId) => call('stopped', { pluginId, instanceId }),
    request: (identity, request) => call('request', { ...identity, request }),
    cancel: (identity, requestId) => call('cancel', { ...identity, requestId }),
    async listenRemoteEvents(session, listener) {
      await ensure();
      let current = receivers.get(session);
      if (!current) { current = new Set(); receivers.set(session, current); }
      current.add(listener);
      return () => { current?.delete(listener); if (!current?.size) receivers.delete(session); };
    },
    beginReload: instances => call('reload/begin', { instances }),
    commitReload: token => call('reload/commit', { token }),
    cancelReload: token => call('reload/cancel', { token }),
    readProfile: async name => call('profile/read', { name: name ?? (await profileStatus()).current }),
    listProfiles: profileStatus,
    selectProfile: async name => {
      const status = await profileStatus();
      if (!status.names.includes(name)) throw new HostCallError('INVALID_ARGUMENT', 'Unknown Web profile');
      await call('profile/read', { name });
      globalThis.localStorage.setItem(profileKey, name);
      return { ...status, selected: name };
    },
    restoreBuiltinConfiguration: async () => {
      globalThis.localStorage.removeItem(profileKey);
      runningProfile = undefined;
    },
  };
}
