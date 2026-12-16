// Adapted from Folia's wallReflowMotion.ts and useBravaisReflowDriver.ts (AGPL-3.0).
import { BLOCK_COLS } from './upstream/components/wall/blockTemplates.ts';
import { getPitch } from './upstream/components/wall/layout.ts';
import { BRAVAIS_METRICS } from './upstream/library/suites/bravais/bravaisConstants.ts';

const span = BLOCK_COLS * getPitch(BRAVAIS_METRICS) - BRAVAIS_METRICS.gap;
// Folia's unit-block, mass-1 spring: stiffness 300, damping 34, zero initial velocity.
const decay = 34 / 2;
const angular = Math.sqrt(300 - decay ** 2);
const displacement = seconds => 1 - Math.exp(-decay * seconds)
  * (Math.cos(angular * seconds) + decay / angular * Math.sin(angular * seconds));
const speed = seconds => 300 / angular * Math.exp(-decay * seconds) * Math.sin(angular * seconds);
let duration = 0;
while (Math.abs(1 - displacement(duration / 1000)) * span > .5 || Math.abs(speed(duration / 1000)) * span > 2) {
  duration++;
}
const segments = Math.round(duration / 4);
const samples = Array.from({ length: segments + 1 }, (_, i) => i === segments ? 1
  : Math.round(displacement(duration * i / segments / 1000) * 1e5) / 1e5);

const same = (a, b) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
const rect = ({ x, y, width, height }) => ({ x, y, width, height });

export function createWallReflow(painted = () => {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const tracks = new Map();
  let frame = 0;
  function paint(view, box) {
    if (view.drawn && same(view.drawn, box)) return;
    view.drawn = box;
    const { style } = view.tile;
    style.transform = 'translate3d(' + box.x + 'px,' + box.y + 'px,0)';
    style.width = box.width + 'px';
    style.height = box.height + 'px';
    painted(view.tile, box);
  }
  function drop(view) {
    tracks.delete(view);
    view.tile.removeAttribute('data-bravais-reflowing');
  }
  function tick(now) {
    frame = 0;
    for (const [view, { from, to, start }] of tracks) {
      if (reduce.matches || now >= start + duration) {
        paint(view, to);
        drop(view);
        continue;
      }
      const sample = Math.max(0, (now - start) / duration) * segments;
      const index = Math.floor(sample);
      const progress = samples[index] + (samples[index + 1] - samples[index]) * (sample - index);
      const mix = name => from[name] + (to[name] - from[name]) * progress;
      paint(view, { x: mix('x'), y: mix('y'), width: mix('width'), height: mix('height') });
    }
    if (tracks.size) frame = requestAnimationFrame(tick);
  }
  return {
    place(view, cell, changeAt, jumpedWorld) {
      const to = rect(cell);
      if (!jumpedWorld && view.target && same(view.target, to)) return;
      view.target = to;
      if (!jumpedWorld && view.drawn && changeAt !== null && !reduce.matches && !same(view.drawn, to)) {
        // Retarget from the last painted rect, not the old destination. Every tile shares start time.
        tracks.set(view, { from: view.drawn, to, start: changeAt });
        view.tile.setAttribute('data-bravais-reflowing', '');
        if (!frame) frame = requestAnimationFrame(tick);
      } else {
        drop(view);
        paint(view, to);
      }
    },
    drop,
    dispose() {
      cancelAnimationFrame(frame);
      frame = 0;
      tracks.clear();
    },
  };
}