import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { createTrackUpdates } from '../../models/trackUpdates';
import { registerDurationMenu } from './menu';
import { registerTrackMenuSetting } from './settings-ui';
import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/track-info-remote.json';
import type { TrackInfoService } from './types';

export const name = 'mono.track-info';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: Object.keys(contract.methods) });
  let active = true;
  ctx.effect(() => () => { active = false; });
  const call = async <T>(method: string, request: unknown): Promise<T> => {
    if (!active) throw new Error('Track information service has stopped');
    const result = await remote[method]({ request });
    if (!active) throw new Error('Track information service has stopped');
    return result as T;
  };
  const updates = createTrackUpdates();
  ctx.effect(() => () => updates.dispose());
  const service: TrackInfoService = {
    subscribeUpdates: updates.subscribe,
    readAudioInfo: request => call('readAudioInfo', request),
    async updateMetadata(request) {
      const result = await call<Awaited<ReturnType<TrackInfoService['updateMetadata']>>>('updateMetadata', request);
      const { id, ...patch } = result;
      updates.publish({ id, patch });
      return result;
    },
    async refreshDuration(request) {
      const result = await call<Awaited<ReturnType<TrackInfoService['refreshDuration']>>>('refreshDuration', request);
      updates.publish({ id: request.id, patch: { duration: result.duration } });
      return result;
    },
    updateCover: request => call('updateCover', request),
    cropCover: request => call('cropCover', request),
    readCoverOriginal: path => call('readCoverOriginal', { path }),
  };
  ctx.provide('mono.track-info', service);
  ctx.inject(['mono.slots'], registerTrackMenuSetting);
  ctx.inject(['mono.slots', 'mono.track-info'], registerDurationMenu);
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.track-info': TrackInfoService }
}
