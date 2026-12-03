import upstream from './upstream.js';
import manifest from './manifest.json' assert { type: 'json' };
import { createProvider } from '../nairocy-shared/adapter.mjs';

const provider = createProvider(upstream, manifest);
export const search = params => provider.search(params);
export const qualities = params => provider.qualities(params);
export const resolveMusic = params => provider.resolveMusic(params);
export const resolveLyrics = params => provider.resolveLyrics(params);
export const resolveCover = params => provider.resolveCover(params);
