import type { RemoteServiceDescriptor, RemoteCallDelegation, OperationStatus, TrackedCall } from './remote';

export interface GatewayRequestOptions { signal?: AbortSignal; timeoutMs?: number }
export interface GatewayProviderIdentity { pluginId: string; instanceId: string; revision: string }
export interface GatewayCallOptions extends GatewayRequestOptions { expectedProvider?: GatewayProviderIdentity; delegation?: RemoteCallDelegation; operationId?: string; durable?: boolean }
export interface GatewaySubscriptionOptions extends GatewayRequestOptions { expectedProvider?: GatewayProviderIdentity; deferActivation?: boolean; bandCount?: number }
export interface GatewaySubscription { activate(): Promise<void>; close(): Promise<void>; done: Promise<void> }
export interface GatewayHandle {
  descriptor: RemoteServiceDescriptor;
  call<T = unknown>(method: string, params: unknown, options?: GatewayCallOptions): Promise<T>;
  subscribe(topic: string, listener: (data: unknown) => void | Promise<void>, options?: GatewaySubscriptionOptions): Promise<GatewaySubscription>;
  startCall<T = unknown>(method: string, params: unknown, options?: GatewayCallOptions): TrackedCall<T>;
  status(operationId: string): Promise<OperationStatus>;
  close(): Promise<void>;
}
export interface GatewayService {
  resolve(serviceId: string, options?: GatewayRequestOptions): Promise<GatewayHandle>;
  status?(serviceId: string, operationId: string, options?: GatewayRequestOptions): Promise<OperationStatus>;
  call<T = unknown>(serviceId: string, method: string, params: unknown, options?: GatewayCallOptions): Promise<T>;
  subscribe(serviceId: string, topic: string, listener: (data: unknown) => void | Promise<void>, options?: GatewaySubscriptionOptions): Promise<GatewaySubscription>;
}
