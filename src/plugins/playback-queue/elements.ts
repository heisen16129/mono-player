import { nextTick } from 'vue';
import type { PlaybackQueueService } from '../../../packages/plugin-contracts/src/playback-queue';

/** DOM resources belong to the queue plugin, shared by all of its entry buttons. */
export function createQueueElements(service: PlaybackQueueService) {
  const controls = new Set<HTMLElement>(), rows = new Map<number, Set<HTMLElement>>();
  let active = true, listening = false, revision = 0;
  const element = (value: unknown): value is HTMLElement => typeof HTMLElement !== 'undefined' && value instanceof HTMLElement;
  function prune() {
    if (!active) return;
    for (const control of controls) if (!control.isConnected) controls.delete(control);
    for (const [id, elements] of rows) {
      for (const row of elements) if (!row.isConnected) elements.delete(row);
      if (!elements.size) rows.delete(id);
    }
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
    setTrack(id: number, value: unknown) {
      if (!active) return;
      if (element(value)) { const elements = rows.get(id) ?? new Set<HTMLElement>(); elements.add(value); rows.set(id, elements); }
      else queueMicrotask(prune);
    },
    async locate() {
      const owner = revision; await nextTick();
      if (!active || owner !== revision || !service.getSnapshot().isOpen) return;
      prune(); const id = service.getSnapshot().context?.activeTrack?.id;
      if (id === undefined) return;
      const row = [...(rows.get(id) ?? [])].find(item => item.getClientRects().length > 0), list = row?.closest<HTMLElement>('.queue-list');
      if (!row || !list) return;
      const rect = row.getBoundingClientRect(), bounds = list.getBoundingClientRect();
      const top = rect.top - bounds.top + list.scrollTop - (list.clientHeight - rect.height) / 2;
      list.scrollTo({ top: Math.max(0, Math.min(top, Math.max(0, list.scrollHeight - list.clientHeight))), behavior: 'smooth' });
    },
    dispose() { if (!active) return; active = false; revision++; stop(); if (listening && typeof document !== 'undefined') document.removeEventListener('pointerdown', outside); listening = false; controls.clear(); rows.clear(); },
  };
}
export type QueueElements = ReturnType<typeof createQueueElements>;
