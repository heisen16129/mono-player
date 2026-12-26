import type { PluginSearchTrack } from '../../../types/plugin';
import { stableStringHash } from '../../../utils/hash';

export function pluginSearchTrackKey(track: PluginSearchTrack) {
  return `${track.providerId}:${track.id}`;
}

export function pluginSearchTrackId(track: PluginSearchTrack) {
  return -Math.abs(stableStringHash(pluginSearchTrackKey(track)));
}

export function mergePluginSearchTracks(previous:PluginSearchTrack[],page:PluginSearchTrack[]):PluginSearchTrack[]{
 return [...new Map([...previous,...page].map(track=>[pluginSearchTrackKey(track),track])).values()];
}
