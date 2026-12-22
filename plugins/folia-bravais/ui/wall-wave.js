// Folia's diagonal lift-wave ordering and timing (AGPL-3.0); Mono uses DOM animations.
import { getWaveStagger, WALL_WAVE_LIFT, WALL_WAVE_MAX_DELAY_MS, WALL_WAVE_EXIT_TOTAL_MS,
  WALL_WAVE_OUT_MS, WALL_WAVE_IN_MS } from './upstream/library/suites/bravais/bravaisWallWave.ts';
import { BRAVAIS_METRICS, BRAVAIS_REDUCED_FADE_MS } from './upstream/library/suites/bravais/bravaisConstants.ts';
import { getMonoWallScale } from './wall-scale.js';

export function createWallWave(tiles, viewport) {
  let current;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function cancel() {
    const old = current;
    current = undefined;
    if (!old) return;
    old.controller.abort();
    for (const animation of old.animations) animation.cancel();
  }
  const play = (wave, entering, remaining = 0, fade = false) => {
    const field = viewport.getBoundingClientRect();
    const zoom = getMonoWallScale(viewport.clientWidth, viewport.clientHeight);
    // Add motion after the tile's world transform so scaling does not change its world position.
    const hidden = { opacity: 0, transform: 'translateY(-' + WALL_WAVE_LIFT + 'px) scale(.88)' };
    const shown = { opacity: 1, transform: 'translateY(0px) scale(1)' };
    const candidates = tiles().filter(tile => tile.isConnected && typeof tile.animate === 'function').map(tile => ({
      tile, box: tile.getBoundingClientRect(),
    })).filter(({ box }) => box.right > field.left - 24 && box.left < field.right + 24 &&
      box.bottom > field.top - 24 && box.top < field.bottom + 24);
    for (const { tile, box } of candidates.slice(0, 400)) {
      if (fade) {
        wave.animations.add(tile.animate(entering ? [{opacity:0},{opacity:1}] : [{opacity:1},{opacity:0}], {
          duration:BRAVAIS_REDUCED_FADE_MS/2, easing:entering?'ease-out':'ease-in', fill:'both',
        }));
        continue;
      }
      const stagger = Math.round(getWaveStagger({ x: (box.left - field.left) / zoom, y: (box.top - field.top) / zoom },
        { left: 0, top: 0 }, BRAVAIS_METRICS));
      const timing = {
        duration: entering ? WALL_WAVE_IN_MS : WALL_WAVE_OUT_MS,
        delay: entering ? remaining + stagger : WALL_WAVE_MAX_DELAY_MS - stagger,
        easing: entering ? 'cubic-bezier(.2,.9,.3,1.04)' : 'cubic-bezier(.4,0,1,1)', fill: 'both',
      };
      const frames = entering ? [hidden, shown] : [shown, hidden];
      wave.animations.add(tile.animate(frames.map(({opacity}) => ({opacity})), timing));
      wave.animations.add(tile.animate(frames.map(({transform}) => ({transform})), {...timing, composite:'add'}));
    }
    return Promise.allSettled([...wave.animations].map(a => a.finished));
  };
  return {
    cancel,
    async run(commit, {fadeWhenReduced=false}={}) {
      cancel();
      const wave = { controller: new AbortController(), animations: new Set() };
      const { signal } = wave.controller;
      current = wave;
      const started = performance.now();
      const minimize=reduced.matches;
      try {
        if (!minimize || fadeWhenReduced) await play(wave, false, 0, minimize);
        if (signal.aborted) return;
        const changed = await commit(signal);
        if (signal.aborted || (minimize && !fadeWhenReduced) || changed === false) return;
        const hadExit = wave.animations.size !== 0;
        for (const animation of wave.animations) animation.cancel();
        wave.animations.clear();
        const rest = hadExit && !minimize ? Math.max(0, WALL_WAVE_EXIT_TOTAL_MS - (performance.now() - started)) : 0;
        await play(wave, true, rest, minimize);
      } finally {
        if (current === wave) cancel();
      }
    },
  };
}