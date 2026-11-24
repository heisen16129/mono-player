import type { FanState } from '../state.mjs';

export function createLyricsView(
  elements: { get(selector: string): HTMLElement; scroll: HTMLElement; empty: HTMLElement },
  state: FanState,
  mono: { player: { seek(seconds: number): void } },
  signal: AbortSignal,
): { render(): void; configure(): void; status(): void; tick(time: number, now: number): boolean; destroy(): void };
