// Folia's minimal rectangle reveal and 420ms camera tween, adapted to Mono's transport safe area.
import { resolveRevealCenter } from './upstream/components/wall/revealRect.ts';
import { posterScreenBox, resolvePosterRevealCenter } from './upstream/library/suites/bravais/bravaisPosterReveal.ts';
import { BRAVAIS_METRICS, BRAVAIS_REVEAL_PAD_PX, BRAVAIS_CAMERA_TWEEN_S } from './upstream/library/suites/bravais/bravaisConstants.ts';

function cubic(t, a, b) {
  const u = 1 - t;
  return 3 * u * u * t * a + 3 * u * t * t * b + t ** 3;
}

export function revealEase(progress) {
  if (progress <= 0 || progress >= 1) return progress;
  let low = 0, high = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (low + high) / 2;
    if (cubic(mid, .22, .36) < progress) low = mid;
    else high = mid;
  }
  return cubic((low + high) / 2, 1, 1);
}

export function revealCover(camera, plan, rect, field, transport, centered = false) {
  if (!plan.input) return;
  const pad = BRAVAIS_REVEAL_PAD_PX;
  const fieldBottom = field.getBoundingClientRect().bottom;
  const transportBounds = transport.getBoundingClientRect();
  const bottomInset = Math.max(pad, transportBounds.height ? fieldBottom - transportBounds.top + 8 : pad);
  const { input, geometry } = plan;
  let framed = input;
  if (centered && (input.tiltDeg || input.poster)) {
    let center = input.center;
    for (let i = 0; i < 4; i++) {
      const box = posterScreenBox(rect, { ...input, center });
      center = {
        x: center.x + ((box.left + box.right - input.view.width) / 2) / input.view.scale,
        y: center.y + ((box.top + box.bottom - (pad + input.view.height - bottomInset)) / 2) / input.view.scale,
      };
    }
    framed = { ...input, center };
  }
  const target = input.tiltDeg || input.poster
    ? resolvePosterRevealCenter({ rect, frame: framed, posterWidth: input.openWidth, pad, bottomInset })
    : resolveRevealCenter({ rect, center: input.center, view: input.view, metrics: BRAVAIS_METRICS,
        anchorX: plan.anchorX, anchorY:plan.anchorY, seamWidth: geometry.seam.width, pad, bottomInset, centered });
  camera.moveTo(target, BRAVAIS_CAMERA_TWEEN_S * 1000, revealEase);
}
// Shared Folia GridLocateButton chrome: Lucide Crosshair, 520ms ring and 420ms mark.
export function mountSongLocator(button, onLocate) {
  const crosshair = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><line x1="12" x2="12" y1="2" y2="6"/><line x1="12" x2="12" y1="18" y2="22"/><line x1="2" x2="6" y1="12" y2="12"/><line x1="18" x2="22" y1="12" y2="12"/></svg>';
  button.classList.add('folio-song-locator');
  button.innerHTML = crosshair;
  button.onclick = () => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      button.innerHTML = '<span class="locate-ring" aria-hidden="true"></span>' + crosshair;
      button.lastElementChild.classList.add('locate-mark');
    }
    onLocate();
  };
  return (visible, here = visible) => {
    button.hidden = !visible;
    button.dataset.gridLocate = here ? 'here' : 'elsewhere';
  };
}
