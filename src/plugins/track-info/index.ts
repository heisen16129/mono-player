import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/track-info-remote.json';
import type { TrackInfoService } from './types';
import type {} from '../file-operations';

export const name = 'mono.track-info';
export const inject = ['mono.remote-client', 'mono.file-operations'];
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
  const service: TrackInfoService = {
    readAudioInfo: request => call('readAudioInfo', request),
    updateMetadata: request => call('updateMetadata', request),
    refreshDuration: request => call('refreshDuration', request),
    updateCover: request => call('updateCover', request),
    cropCover: request => call('cropCover', request),
    readCoverOriginal: path => call('readCoverOriginal', { path }),
    revealFile: path => ctx['mono.file-operations'].revealFile(path),
  };
  ctx.provide('mono.track-info', service);
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.track-info': TrackInfoService }
}
