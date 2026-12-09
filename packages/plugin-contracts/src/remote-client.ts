import type { GatewayCallOptions, GatewayRequestOptions, GatewaySubscription, GatewaySubscriptionOptions } from './gateway';
import type { OperationStatus, TrackedCall } from './remote';

/** Consumer-side selection; native manifest dependencies still decide access. */
export interface RemoteImportDeclaration<M extends string = string, E extends string = string> {
  namespace: string;
  methods: readonly M[];
  events?: readonly E[];
  expectedProvider?: { pluginId: string; instanceId: string; revision: string };
}
export type RemoteMethod = <T = unknown>(params: unknown, options?: GatewayCallOptions) => Promise<T>;
export type RemoteNamespace<M extends string = string, E extends string = string> = {
  readonly [K in M]: RemoteMethod;
} & {
  $subscribe(topic: E, listener: (data: unknown) => void | Promise<void>, options?: GatewaySubscriptionOptions): Promise<GatewaySubscription>;
  $start<T = unknown>(method: M, params: unknown, options?: GatewayCallOptions): TrackedCall<T>;
  $status(operationId: string): Promise<OperationStatus>;
  $close(): Promise<void>;
};
/** Consumer contract modules may merge known namespace types into this map. */
export interface RemoteNamespaceMap {}
export type RemoteClient = RemoteNamespaceMap & {
  $mount<M extends string, E extends string = never>(declaration: RemoteImportDeclaration<M, E>, options?: GatewayRequestOptions): Promise<RemoteNamespace<M, E>>;
  $unmount(namespace: string): Promise<void>;
  $close(): Promise<void>;
};
