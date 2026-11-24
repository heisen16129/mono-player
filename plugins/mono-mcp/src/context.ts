export interface ProviderIdentity { pluginId: string; instanceId: string; revision: string }
export interface RemoteApi { [method: string]: (params: unknown, options?: { signal?: AbortSignal; timeoutMs?: number }) => Promise<unknown> }
export interface Context {
  get(name: 'mono.host'): { request<T>(method: string, params: unknown, options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<T> };
  provide(name: string, value: object): unknown;
  effect(effect: () => () => void | Promise<void>): unknown;
  remote: {
    expose(declaration: object): unknown;
    $mount(declaration: { namespace: string; methods: string[]; expectedProvider: ProviderIdentity }): Promise<RemoteApi>;
    $unmount(namespace: string): Promise<void>;
  };
}
