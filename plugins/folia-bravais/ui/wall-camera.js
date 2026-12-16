import { computeBravaisFrame, getTiltReach, withTilt, planPosterOpening } from './upstream/library/suites/bravais/bravaisFrame.ts';
import { BRAVAIS_METRICS, BRAVAIS_SEAM_HOME_WIDTH, BRAVAIS_SEAM_FULL_WIDTH, BRAVAIS_SEAM_SPINE_WIDTH,
  BRAVAIS_SEAM_TWEEN_S, BRAVAIS_POSTER_TILT_DEG, BRAVAIS_SEAM_POSTER_MIN_WIDTH, BRAVAIS_SEAM_POSTER_MAX_WIDTH,
  BRAVAIS_SEAM_POSTER_VIEWPORT_RATIO } from './upstream/library/suites/bravais/bravaisConstants.ts';
import { formatWorldTransform, getViewWorldBounds } from './upstream/components/wall/wallView.ts';
import { nearestSeamBoundaryX } from './upstream/components/wall/seamPlan.ts';
import { getBlockSize, getBlockSlots, collectWallSlots, layoutFocusedBlock, parseWallSlotKey } from './upstream/components/wall/wallSlots.ts';
import { getInfiniteSlotItem, getStartWrapOffset } from './upstream/components/wall/startTile.ts';
import { createWallWheelClassifier, wallWheelDelta, stepWallWheel, WALL_PAN_INERTIA } from './upstream/components/wall/wallPanMotion.ts';

import { canReuseFinitePlan, planBravaisFinite, resolveFiniteCameraRange } from './upstream/library/suites/bravais/bravaisFiniteWall.ts';
import { clampToCameraRange } from './upstream/components/wall/finiteWall.ts';

import { getMonoWallScale } from './wall-scale.js';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createBravaisCamera(field, moved) {
  const center = { x: 0, y: 80 };
  let anchorX = nearestSeamBoundaryX(0, BRAVAIS_METRICS);
  let pointer, suppressClick = false, motion = 0, pending = { x: 0, y: 0 }, tickAt = 0;
  let finite, range, opening;
  // Folia useBravaisSeam: cubic-bezier(.65, 0, .35, 1) on the width, sharing the stage frame.
  function easing(t) {
    if (t >= 1) return 1;
    if (t <= 0) return 0;
    let lo=0, hi=1;
    for(let i=0;i<16;i++){
      const m=(lo+hi)/2, u=1-m;
      if (3*u*u*m*.65 + 3*u*m*m*.35 + m*m*m < t) lo=m;
      else hi=m;
    }
    const m=(lo+hi)/2; return m*m*(3-2*m);
  }
  function sample(width, tilt, now) {
    const value = opening && easing(Math.max(0, Math.min(1, (now-opening.at)/(BRAVAIS_SEAM_TWEEN_S*1000))));
    const current = opening ? { width: opening.fromWidth+(opening.width-opening.fromWidth)*value,
      tilt: opening.fromTilt+(opening.tilt-opening.fromTilt)*value } : { width, tilt };
    if (!opening || reduce()) opening = { width, tilt, fromWidth:width, fromTilt:tilt, at:now-BRAVAIS_SEAM_TWEEN_S*1000 };
    else if (opening.width !== width || opening.tilt !== tilt) opening = { width, tilt, fromWidth:current.width, fromTilt:current.tilt, at:now };
    else return { ...current, changing: value < 1 };
    return { width:opening.fromWidth, tilt:opening.fromTilt, changing:opening.width!==opening.fromWidth || opening.tilt!==opening.fromTilt };
  }
  const constrain = () => { if (range) Object.assign(center, clampToCameraRange(center, range)); };
  const wheelSource = createWallWheelClassifier();
  const stop = () => { cancelAnimationFrame(motion); motion = 0; pending = { x: 0, y: 0 }; };
  function move(dx, dy, direct = false) {
    const scale = getMonoWallScale(field.clientWidth, field.clientHeight);
    center.x += dx / scale; center.y += dy / scale;
    constrain();
    moved(direct);
  }
  const albumWidth = width => Math.min(width * .62, Math.max(BRAVAIS_SEAM_POSTER_MIN_WIDTH, Math.min(BRAVAIS_SEAM_POSTER_MAX_WIDTH, width * BRAVAIS_SEAM_POSTER_VIEWPORT_RATIO)));
  function recenter(resetY = false, album = false) {
    stop();
    anchorX = nearestSeamBoundaryX(center.x, BRAVAIS_METRICS);
    center.x = anchorX;
    if (resetY) center.y = 80;
    if (album) {
      const width = field.clientWidth;
      const pose = planPosterOpening({ center, view: { width, height: field.clientHeight, scale: getMonoWallScale(width, field.clientHeight) }, width: albumWidth(width), preferX: anchorX });
      Object.assign(center, pose.center);
    }
    moved();
  }
  function step(now) {
    const { step, pending: remaining } = stepWallWheel(pending, now - tickAt);
    tickAt = now; pending = remaining;
    move(step.x, step.y);
    motion = pending.x || pending.y ? requestAnimationFrame(stepWheel) : 0;
  }
  const stepWheel = step;
  const wheel = event => {
    if (event.ctrlKey) return;
    event.preventDefault();
    const { dx, dy } = wallWheelDelta(event, field.clientHeight);
    if (reduce() || wheelSource(event) === 'trackpad') { stop(); move(dx, dy); return; }
    if (!pending.x && !pending.y) stop();
    pending.x += dx; pending.y += dy;
    // Move a first frame immediately, then use Folia's exponential wheel follow.
    if (!motion) { tickAt = performance.now() - 16; step(performance.now()); }
  };
  function pointerDown(event) {
    if (!event.isPrimary || event.button !== 0) return;
    stop(); suppressClick = false;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, initialX: event.clientX, initialY: event.clientY,
      when: performance.now(), vx: 0, vy: 0, moved: false };
  }
  function pointerMove(event) {
    if (pointer?.id !== event.pointerId) return;
    if (!pointer.moved && Math.hypot(event.clientX - pointer.initialX, event.clientY - pointer.initialY) < 5) return;
    if (!pointer.moved) {
      pointer.moved = true; suppressClick = true;
      field.setPointerCapture(event.pointerId);
      field.classList.add('is-panning');
    }
    const now = performance.now(), dx = pointer.x - event.clientX, dy = pointer.y - event.clientY;
    const dt = Math.max(12, now - pointer.when);
    Object.assign(pointer, { vx: dx * 1000 / dt, vy: dy * 1000 / dt, x: event.clientX, y: event.clientY, when: now });
    move(dx, dy);
  }
  function pointerEnd(event) {
    if (pointer?.id !== event.pointerId) return;
    const released = pointer; pointer = undefined;
    field.classList.remove('is-panning');
    const settings = WALL_PAN_INERTIA;
    if (event.type !== 'pointerup' || !released.moved || reduce() || performance.now() - released.when > settings.staleReleaseMs) return;
    const limit = speed => Math.min(settings.maxSpeed, Math.max(-settings.maxSpeed, speed));
    const vx = limit(released.vx), vy = limit(released.vy);
    if (Math.hypot(vx, vy) < settings.minSpeed) return;
    const from = performance.now(); let previous = 0;
    const glide = time => {
      const remaining = Math.exp(-(time - from) / settings.timeConstant), progress = 1 - remaining, delta = progress - previous;
      previous = progress;
      move(vx * settings.power * delta, vy * settings.power * delta);
      motion = Math.hypot(vx, vy) * settings.power * remaining > settings.restDelta ? requestAnimationFrame(glide) : 0;
    };
    motion = requestAnimationFrame(glide);
  }
  function key(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const steps = { ArrowLeft: [-120, 0], ArrowRight: [120, 0], ArrowUp: [0, -120], ArrowDown: [0, 120] };
    if (event.key === 'Home') { event.preventDefault(); recenter(true); }
    else if (Object.hasOwn(steps, event.key)) { event.preventDefault(); stop(); move(...steps[event.key], true); }
  }
  const listeners = [['wheel', wheel, { passive: false }], ['pointerdown', pointerDown], ['pointermove', pointerMove],
    ['pointerup', pointerEnd], ['pointercancel', pointerEnd], ['lostpointercapture', pointerEnd], ['keydown', key],
    ['click', event => { if (event.detail && suppressClick) { suppressClick = false; event.preventDefault(); event.stopPropagation(); } }, true],
    ['dragstart', event => event.preventDefault()]];
  for (const args of listeners) field.addEventListener(...args);
  return {
    pan: move, recenter,
    position: () => ({ ...center }),
    snapshot: () => ({ ...center, anchorX }),
    restore(pose) {
      if (!pose || ![pose.x, pose.y, pose.anchorX].every(Number.isFinite)) return;
      stop();
      finite = range = undefined;
      anchorX = pose.anchorX;
      center.x = pose.x; center.y = pose.y;
      moved();
    },
    moveTo(target, durationMs = 320, ease = t => 1 - (1 - t) ** 3) {
      stop();
      if (reduce() || !(durationMs > 0)) {
        Object.assign(center, target); constrain(); moved(true); return;
      }
      const from = { ...center }, begin = performance.now();
      const frameTo = now => {
        const t = Math.max(0, Math.min(1, (now - begin) / durationMs)), p = ease(t);
        center.x = from.x + (target.x - from.x) * p;
        center.y = from.y + (target.y - from.y) * p;
        constrain(); moved(true);
        motion = t < 1 ? requestAnimationFrame(frameTo) : 0;
      };
      motion = requestAnimationFrame(frameTo);
    },
    frame(detail, tilted, album = false, filtered = null, collection = null, homeHidden = false) {
      const view = { width: field.clientWidth, height: field.clientHeight, scale: getMonoWallScale(field.clientWidth, field.clientHeight) };
      const contentWidth = collection === 'spine' ? BRAVAIS_SEAM_SPINE_WIDTH : album ? albumWidth(view.width) : detail ? Math.min(BRAVAIS_SEAM_FULL_WIDTH, Math.max(150, view.width * .29))
        : view.width < 650 ? BRAVAIS_SEAM_SPINE_WIDTH : BRAVAIS_SEAM_HOME_WIDTH;
      const targetWidth = homeHidden ? 0 : contentWidth;
      const targetTilt = tilted && collection ? (collection === 'full' ? -4 : 0) : tilted && detail ? BRAVAIS_POSTER_TILT_DEG : 0;
      const openingFrame = sample(targetWidth,targetTilt,performance.now());
      const openWidth = openingFrame.width;
      if (filtered) {
        const count = Math.max(filtered.count, filtered.capacity);
        if (!canReuseFinitePlan(finite, { anchorX, count })) finite = planBravaisFinite({ anchorX, center, view, count });
        range = resolveFiniteCameraRange({ finite, itemCount: filtered.count, view, seamWidth: targetWidth });
        constrain();
      } else { finite = range = undefined; }
      const input = { center: { ...center }, view, anchorX, openWidth, contentWidth,
        hidden: false, poster: album, tiltDeg: openingFrame.tilt };
      const geometry = computeBravaisFrame(input);
      // These covers already fill the whole block pitch, unlike Folia's default gapped tiles.
      // Align both block edges to the rendered seam, retaining the same tilt and camera rounding.
      const blockEdge = (anchorX + BRAVAIS_METRICS.gap / 2) * view.scale;
      const seamLeft = geometry.seam.x - geometry.seam.width / 2;
      const seamRight = geometry.seam.x + geometry.seam.width / 2;
      const overlap = geometry.seam.width > 27 ? 0.5 / (window.devicePixelRatio || 1) : 0;
      geometry.left.x = seamLeft - blockEdge + overlap;
      geometry.right.x = seamRight - blockEdge - overlap;
      const bounds = getViewWorldBounds(center, view, { seamWidth: geometry.seam.width, overscan: 110 });
      const reach = getTiltReach(view, geometry.tilt);
      bounds.left -= reach.left / view.scale; bounds.right += reach.right / view.scale;
      bounds.top -= reach.top / view.scale; bounds.bottom += reach.bottom / view.scale;
      const left = withTilt(formatWorldTransform(geometry.left.x, geometry.left.y, view.scale), geometry.tilt);
      const right = withTilt(formatWorldTransform(geometry.right.x, geometry.right.y, view.scale), geometry.tilt);
      const seam = withTilt(`translateX(${geometry.seam.x - geometry.seam.width / 2}px)`, geometry.tilt);
      // The rail content stays at its original height; only its surface extends past the rotated viewport.
      const seamBleed = !album && geometry.tilt.deg !== 0
        ? { top: Math.max(0, Math.ceil(reach.top + 2)), bottom: Math.max(0, Math.ceil(reach.bottom + 2)) }
        : { top: 0, bottom: 0 };
      return { view, geometry, bounds, left, right, seam, seamBleed, anchorX, finite, input, targetWidth:contentWidth, opening: openingFrame.changing };
    },
    dispose() { stop(); for (const args of listeners) field.removeEventListener(...args); },
  };
}

// Folia resolves the copy nearest the seam, even if it is outside the rendered viewport.
export function nearestSongSlot(frame, count, rank, startKey) {
  if (rank < 0 || !count || !frame.input) return null;
  const { width, height } = getBlockSize(BRAVAIS_METRICS);
  const x = frame.anchorX ?? frame.input.center.x, y = frame.input.center.y;
  const col = Math.floor(x / width), row = Math.floor(y / height);
  const wrap = getStartWrapOffset(startKey ? parseWallSlotKey(startKey) : null, count);
  let nearest = null, distance = Infinity;
  for (let j = row - 4; j <= row + 4; j++) {
    for (let i = col - 4; i <= col + 4; i++) {
      for (const slot of getBlockSlots(i,j,BRAVAIS_METRICS)) {
        const index = frame.finite ? frame.finite.rankOfSlot.get(slot.key) : getInfiniteSlotItem(slot,count,wrap);
        if (index !== rank) continue;
        const d = (slot.centerX - x) ** 2 + (slot.centerY - y) ** 2;
        if (d < distance) { distance = d; nearest = slot; }
      }
    }
  }
  return nearest;
}

export function posterWindow(frame, cards, focusKey, startKey) {
  if (!cards.length) return [];
  const focus = focusKey && parseWallSlotKey(focusKey);
  const reflow = focus ? layoutFocusedBlock(focus.column, focus.row, focus.slotIndex, BRAVAIS_METRICS) : null;
  const sourceSlots = collectWallSlots(frame.bounds, BRAVAIS_METRICS, 320);
  const slots = reflow ? [...sourceSlots.filter(slot => slot.column !== focus.column || slot.row !== focus.row), ...reflow] : sourceSlots;
  const wrap = getStartWrapOffset(startKey ? parseWallSlotKey(startKey) : null, cards.length);
  return slots.flatMap(slot => {
    const index = frame.finite ? frame.finite.rankOfSlot.get(slot.key) : getInfiniteSlotItem(slot, cards.length, wrap);
    if (index == null || index >= cards.length) return [];
    const source = cards[index], covers = source.covers;
    const variant = covers?.length ? covers[((slot.column + slot.row * 3 + slot.slotIndex * 7) % covers.length + covers.length) % covers.length] : null;
    const card = variant ? { ...source, artwork: variant.artwork, artId: variant.id, coverVersion: variant.coverVersion } : source;
    return [{ ...slot, width: slot.width + BRAVAIS_METRICS.gap, height: slot.height + BRAVAIS_METRICS.gap, card, rank: index, side: slot.centerX < frame.anchorX ? 'left' : 'right' }];
  });
}
