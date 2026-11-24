import { useLayoutEffect, useRef } from 'react';
import { beginBeatFxTrack, setBeatFxLiveEffects, tickBeatFx } from '@folia/services/beatFx/beatFxLive';
import { getVisualizerRegistryEntry } from '@folia/components/visualizer/registry';
import type { ConfigValues } from '../../packages/plugin-contracts/src/config';

export function drumsFor(mode: string) {
  return getVisualizerRegistryEntry(mode).beatEffects?.filter(effect => !effect.retired && effect.source === 'drums') ?? [];
}

export function beatsFor(mode: string) {
  return getVisualizerRegistryEntry(mode).beatEffects?.filter(effect => !effect.retired && effect.source === 'beats') ?? [];
}

export function useDrumClock(mode: string, track: string, config: ConfigValues) {
  const media = useRef({ paused: true, ended: false, currentTime: 0 });
  const effects = [...drumsFor(mode), ...beatsFor(mode)];
  useLayoutEffect(() => {
    if (!effects.length) return;
    beginBeatFxTrack(track);
    return () => { beginBeatFxTrack(null); };
  }, [mode, track]);
  useLayoutEffect(() => {
    const strengths = Object.fromEntries(effects.flatMap(({ id, source, parts }) => {
      const key = (source === 'drums' ? 'drum_' : 'beat_') + id.split('.')[1];
      if (config[key + '_enabled'] === false) return [];
      const strength = Number(config[key] ?? (mode === 'nebbia' ? 1 : 0));
      if (!Number.isFinite(strength) || strength <= 0) return [];
      const value = Math.min(2, strength);
      return [[id, value], ...(parts ?? []).map(part => [id + ':' + part.key, value])];
    }));
    if (!effects.length) return;
    setBeatFxLiveEffects(strengths);
    return () => setBeatFxLiveEffects({});
  }, [mode, config]);

  return (time: number, isPlaying: boolean) => {
    if (!effects.length) return;
    Object.assign(media.current, { currentTime: time, paused: !isPlaying });
    tickBeatFx(media.current as HTMLMediaElement, null);
  };
}
