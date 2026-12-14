<script setup lang="ts">
import { getCurrentScope, onScopeDispose } from 'vue';
import type { SubscribeSpectrum } from '../../../../packages/plugin-contracts/src/audio-spectrum';
import { usePlayerStore } from '../../../stores/player';
import { SlotOutlet } from '../../ui-slots/renderer';

const player = usePlayerStore();
const subscriptions = new Set<() => void>();
let closed = false;
onScopeDispose(() => {
  closed = true;
  for (const release of subscriptions) release();
});

const subscribeSpectrum: SubscribeSpectrum = (options, listener) => {
  if (closed) throw new Error('Lyrics effects are closed');
  if (!getCurrentScope()) throw new Error('Subscribe during effect component setup');
  const stop = player.requirePlayback().subscribeSpectrum(options, listener);
  const release = () => {
    if (subscriptions.delete(release)) stop();
  };
  subscriptions.add(release);
  onScopeDispose(release);
  return release;
};
</script>

<template>
  <SlotOutlet name="lyrics.effects" :slot-props="{ subscribeSpectrum }" />
</template>
