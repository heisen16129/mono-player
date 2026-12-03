import { optionalCoverUrl } from './covers.mjs';
import { createProvider } from './adapter.mjs';
import { fetchWithHeaders as fetcher } from '../../packages/host-js-source/fetch.mjs';
const provider = createProvider({fetcher});

export const search = params => provider.music.search(params);
export const qualities = ({hostConfig = {}, track}) =>
  createProvider({fetcher, getConfig: async () => hostConfig}).music.qualities({trackId:track.id});
export const resolveMusic = ({track, qualityId}) => provider.music.resolve({trackId:track.id, qualityId, sourceRaw:{...track.sourceRaw, artwork:track.artwork ?? track.sourceRaw?.artwork}});
export const resolveLyrics = ({track}) => provider.lyrics.resolve({trackId:track.id});
export async function resolveCover({track}) {
  const url = track.artwork ?? await optionalCoverUrl(fetcher, track.id);
  return url ? {url} : null;
}
