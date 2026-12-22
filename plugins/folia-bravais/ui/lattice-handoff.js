// DOM adaptation of Folia's wallHandoff.ts, useLatticeWallHandoff.ts,
// useBravaisWallHandoff.ts and LatticePoster's transform template (AGPL-3.0).
import {
  getWallHandoffSpot, cubicBezierCss, WALL_HANDOFF_FLIP_OUT_MS,
  WALL_HANDOFF_FLIP_IN_MS, WALL_HANDOFF_WAVE_MS, WALL_HANDOFF_FADE_MS,
  WALL_HANDOFF_PERSPECTIVE_PX, WALL_HANDOFF_OUT_EASE, WALL_HANDOFF_IN_EASE,
  resolveWallHandoffAlignment,
} from './upstream/components/wall/wallHandoff.ts';
import { BRAVAIS_SEAM_TWEEN_S } from './upstream/library/suites/bravais/bravaisConstants.ts';

export function createLatticeHandoff(root, scene) {
  const animations = [];
  let generation = 0, pending = [];
  const phase = (direction, value) => {
    root.dataset.wallHandoff = direction;
    root.dataset.wallHandoffPhase = value;
  };
  function seam(closed) {
    if (!scene || scene.hasAttribute('data-lattice-seam-closed') === closed) return;
    scene.toggleAttribute('data-lattice-seam-closed', closed);
    scene.dispatchEvent(new Event('mono:lattice-seam'));
  }
  const wait = ms => new Promise(resolve => {
    const item = { resolve };
    item.timer = setTimeout(() => { pending = pending.filter(p => p !== item); resolve(); }, ms);
    pending.push(item);
  });
  function reset(resetSeam = false) {
    generation++;
    for (const item of pending.splice(0)) { clearTimeout(item.timer); item.resolve(); }
    for (const animation of animations.splice(0)) animation.cancel();
    root.style.removeProperty('background');
    root.style.removeProperty('opacity');
    root.removeAttribute('data-wall-handoff');
    root.removeAttribute('data-wall-handoff-phase');
    if (resetSeam) seam(false);
  }
  function focusOrigin(surface, selector, fallback) {
    const tile = surface?.querySelector(selector);
    const r = tile?.getBoundingClientRect();
    return r?.width && r.height ? { x:r.x+r.width/2, y:r.y+r.height/2 } : fallback;
  }
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function flip(surface, selector, origin, pitch, incoming) {
    for (const node of surface.querySelectorAll(selector)) {
      const { x,y,width,height } = node.getBoundingClientRect();
      if (!width || !height || x+width<0 || y+height<0 || x>innerWidth || y>innerHeight) continue;
      const { direction, inAt, outAt } = getWallHandoffSpot({x,y,width,height}, origin, pitch);
      const angle = direction * 90;
      const zero = 'perspective(' + WALL_HANDOFF_PERSPECTIVE_PX + 'px) rotateY(0deg)';
      const edge = 'perspective(' + WALL_HANDOFF_PERSPECTIVE_PX + 'px) rotateY(' + (incoming ? -angle : angle) + 'deg)';
      animations.push(node.animate(
        [{ transform: incoming ? edge : zero }, { transform: incoming ? zero : edge }],
        { composite:'add', fill:'both', delay:incoming ? inAt : outAt,
          duration:incoming ? WALL_HANDOFF_FLIP_IN_MS : WALL_HANDOFF_FLIP_OUT_MS,
          easing:cubicBezierCss(incoming ? WALL_HANDOFF_IN_EASE : WALL_HANDOFF_OUT_EASE) }));
    }
  }
  return {
    get busy() { return root.hasAttribute('data-wall-handoff'); },
    async run(opening, { pitch, focus, align, finish }) {
      reset();
      const ticket = generation, direction = opening ? 'to-lattice' : 'from-lattice';
      const center = {x:innerWidth/2,y:innerHeight/2};
      const fade = reduced() || !scene || !root.querySelector('.lattice-poster') || !scene.querySelector('.poster');
      if (opening) {
        root.style.opacity = '0';
        phase(direction, 'closing');
        const sourceSeam = scene?.querySelector('#seam');
        const bounds = sourceSeam?.getBoundingClientRect();
        const wasOpen = (bounds?.[sourceSeam?.dataset.bravaisSeamAxis==='y'?'height':'width'] ?? 0) > .5;
        const origin = focusOrigin(scene, '.poster.is-expanded, .poster:focus-visible', center);
        seam(true);
        if (!fade && wasOpen) await wait(BRAVAIS_SEAM_TWEEN_S * 1000 + 17);
        if (ticket !== generation) return;
        if (!fade) {
          const a = scene.querySelector('#wall-right')?.getBoundingClientRect();
          const b = root.querySelector('.lattice-world')?.getBoundingClientRect();
          if (a && b) align(resolveWallHandoffAlignment({
            homeCard:null, latticeCard:null, homeGridPoint:a, latticeGridPoint:b, pitchPx:pitch,
          }));
        }
        root.style.removeProperty('opacity');
        if (!fade) {
          phase(direction, 'flipping'); root.style.background = 'transparent';
          flip(scene, '.poster', origin, pitch, false);
          flip(root, '.lattice-poster', origin, pitch, true);
        }
      } else if (!fade) {
        phase(direction, 'flipping'); root.style.background = 'transparent';
        const origin = focusOrigin(root, '.lattice-poster.is-expanded, .lattice-poster:focus-visible', focus ?? center);
        flip(root, '.lattice-poster', origin, pitch, false);
        flip(scene, '.poster', origin, pitch, true);
      }
      if (fade) {
        phase(direction, 'fading');
        animations.push(root.animate([{opacity:opening?0:1},{opacity:opening?1:0}], { duration:WALL_HANDOFF_FADE_MS, easing:'ease-out', fill:'both' }));
      }
      await wait(fade ? WALL_HANDOFF_FADE_MS : WALL_HANDOFF_WAVE_MS);
      if (ticket !== generation) return;
      if (!opening) { finish(); seam(false); }
      reset();
    },
    dispose() { reset(true); },
  };
}
