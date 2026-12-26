import type { LifecycleBridge } from './loader/types';
import { bindStorageTransport } from '../plugins/storage/context';

export function withStorageContext(bridge: LifecycleBridge): LifecycleBridge {
  let sequence = 0;
  return { ...bridge, extendContext(context, activation) {
    const scope = bridge.extendContext?.(context, activation) ?? context;
    return bridge.request ? bindStorageTransport(scope, (method, params) => bridge.request!(activation, {
      apiVersion: 2, requestId: `storage-${++sequence}`, method, params,
    }), undefined, activation.manifest.id) : scope;
  } };
}
