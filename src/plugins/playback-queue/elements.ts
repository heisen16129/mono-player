import { nextTick } from 'vue';
import type { PlaybackQueueService } from '../../../packages/plugin-contracts/src/playback-queue';

/** DOM resources belong to the queue plugin, shared by all of its entry buttons. */
export function createQueueElements(service: PlaybackQueueService) {
  const controls = new Set<HTMLElement>();
  let scrollToTrack: ((id: number) => Promise<void>) | undefined;
  let active = true, listening = false, revision = 0;
  const element = (value: unknown): value is HTMLElement => typeof HTMLElement !== 'undefined' && value instanceof HTMLElement;
  function prune() {
    if (!active) return;
    for (const control of controls) if (!control.isConnected) controls.delete(control);
  }
  function outside(event: PointerEvent) {
    if (!active || typeof Node === 'undefined' || !(event.target instanceof Node)) return;
    prune(); if (![...controls].some(control => control.contains(event.target as Node))) service.close();
  }
  function synchronize() {
    if (typeof document === 'undefined') return;
    const open = active && service.getSnapshot().isOpen;
    if (open === listening) return;
    revision++; listening = open;
    if (open) document.addEventListener('pointerdown', outside);
    else document.removeEventListener('pointerdown', outside);
  }
  const stop = service.subscribe(synchronize);
  return {
    setControl(value: unknown) { if (!active) return; if (element(value)) controls.add(value); else queueMicrotask(prune); },
    setLocator(locator?: (id: number) => Promise<void>) {
      if (active) scrollToTrack = locator;
    },
    async locate() {
      const owner = revision; await nextTick();
      if (!active || owner !== revision || !service.getSnapshot().isOpen) return;
      const id = service.getSnapshot().context?.activeTrack?.id;
      if (id !== undefined) await scrollToTrack?.(id);
    },
    dispose() { if (!active) return; active = false; revision++; stop(); if (listening && typeof document !== 'undefined') document.removeEventListener('pointerdown', outside); listening = false; controls.clear(); scrollToTrack = undefined; },
  };
}
export type QueueElements = ReturnType<typeof createQueueElements>;
