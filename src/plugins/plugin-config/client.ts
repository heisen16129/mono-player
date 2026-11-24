import type { ConfigSnapshot,ConfigValues } from '../../../packages/plugin-contracts/src/config';
import type { PageClient,RequestOptions } from '../connection/client';

export function createPluginConfig(client:PageClient) {
  return {
    async watch<T extends ConfigValues = ConfigValues>(listener:(snapshot:ConfigSnapshot<T>) => void|Promise<void>) {
      let latest = -1;
      let delivery = Promise.resolve();
      const deliver = (value:unknown) => {
        const snapshot = value as ConfigSnapshot<T>;
        if (snapshot.revision <= latest) return;
        latest = snapshot.revision;
        const next = delivery.then(() => listener(snapshot));
        delivery = next.catch(() => {});
        return next;
      };
      const subscription = await client.subscribe('config.changed',deliver);
      try { await deliver(subscription.initial); }
      catch (error) { await subscription.close(); throw error; }
      return subscription.close;
    },
    get<T extends ConfigValues = ConfigValues>(options?:RequestOptions):Promise<ConfigSnapshot<T>> {
      return client.request('config.get',{},options);
    },
    set<T extends ConfigValues>(snapshot:ConfigSnapshot<T>,value:T,options?:RequestOptions):Promise<ConfigSnapshot<T>> {
      return client.request('config.set',{packageRevision:snapshot.packageRevision,revision:snapshot.revision,value},options);
    },
  };
}
