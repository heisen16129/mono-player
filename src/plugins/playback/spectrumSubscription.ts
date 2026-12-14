import type { SpectrumFrame, SubscribeSpectrum } from '../../../packages/plugin-contracts/src/audio-spectrum';
import type { GatewaySubscription, GatewaySubscriptionOptions } from '../../../packages/plugin-contracts/src/gateway';

type SpectrumSource = {
  $subscribe(topic: 'spectrum', listener: (value: unknown) => void, options: GatewaySubscriptionOptions): Promise<GatewaySubscription>;
};

export function createSpectrumSubscription(source: SpectrumSource): SubscribeSpectrum {
  return ({ bandCount }, listener) => {
    if (!Number.isInteger(bandCount) || bandCount < 1 || bandCount > 128) {
      throw new RangeError('bandCount must be an integer between 1 and 128');
    }
    let closed = false;
    let subscription: GatewaySubscription | undefined;
    const close = (current: GatewaySubscription) => { void current.close().catch(() => {}); };
    void source.$subscribe('spectrum', value => {
      if (closed) return;
      const { bands, onset } = value as SpectrumFrame;
      listener(bands, onset);
    }, { bandCount }).then(current => {
      if (closed) close(current);
      else {
        subscription = current;
        void current.done.catch(error => { if (!closed) console.warn('Spectrum subscription ended', error); });
      }
    }).catch(error => { if (!closed) console.warn('Spectrum subscription failed', error); });
    return () => {
      if (closed) return;
      closed = true;
      if (subscription) close(subscription);
    };
  };
}
