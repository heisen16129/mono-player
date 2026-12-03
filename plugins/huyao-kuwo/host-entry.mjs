import { createProvider } from './adapter.mjs';
import { fetcher } from '../../packages/host-js-source/fetch.mjs';

let active;
function provider(config = {}) {
  if (!active || active.config.apiKey !== config.apiKey || active.config.defaultQuality !== config.defaultQuality) {
    active = { config, service: createProvider({ fetcher, getConfig: async () => config }) };
  }
  return active.service;
}


export const search = ({hostConfig, ...params}) => provider(hostConfig).music.search(params);
export const qualities = ({hostConfig, track}) => provider(hostConfig).music.qualities({trackId:track.id});
export const resolveMusic = ({hostConfig, track, qualityId}) => provider(hostConfig).music.resolve({trackId:track.id, sourceRaw:track.sourceRaw, qualityId});
export const resolveLyrics = ({hostConfig, track}) => provider(hostConfig).lyrics.resolve({trackId:track.id, sourceRaw:track.sourceRaw});
export const resolveCover = ({hostConfig, track}) => provider(hostConfig).resolveCover(track);
