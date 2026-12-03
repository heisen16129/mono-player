import type { Context } from '@deepseek-ai/cordis';
import type {} from './index';
import type {} from '../track-cover';
import type {} from '../local-lyrics-service';
import type {} from '../lyrics-search';
import type { TrackUpdate } from '../../types/trackUpdate';

export function subscribeTrackUpdates(ctx: Context, listener: (update: TrackUpdate) => void) {
  ctx.inject(['mono.track-info'], child => { child.effect(() => child['mono.track-info'].subscribeUpdates(listener)); });
  ctx.inject(['mono.local-lyrics-service'], child => { child.effect(() => child['mono.local-lyrics-service'].subscribeUpdates(listener)); });
  ctx.inject(['mono.lyrics-search'], child => { child.effect(() => child['mono.lyrics-search'].subscribeUpdates(listener)); });
  ctx.inject(['mono.track-cover'], child => { child.effect(() => child['mono.track-cover'].subscribeUpdates(listener)); });
}
