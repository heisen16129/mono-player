
// Queue view adapted from Folia's Lattice PosterWall (AGPL-3.0).
import { getLatticeGeometry, layoutLattice, layoutExpandedBlock, locateNearestInstance } from './upstream/components/wall/layout.ts';
import { formatWorldTransform } from './upstream/components/wall/wallView.ts';
import { createLatticeHandoff } from './lattice-handoff.js';
import { trackCard } from './model.js';
import { createLatticePlayer } from './lattice-player.js';
import { mountSongLocator, revealEase } from './focus-camera.js';
import { getLatticeWallScale, getLatticeExpandedFace, LATTICE_METRICS } from './lattice-metrics.js';

export function mountLattice({ onArtwork, onPlay, onToggle, onVisibilityChange, previous, next, canPrevious, canNext, modeAction, onSeek, openPlayer, canOpenPlayer, onOpenSettings, favoriteAction, playlistAction, loadLyrics, isCurrent }) {
  const root = document.createElement('section');
  root.id = 'mono-lattice';
  root.className = 'lattice-root lattice-queue-root has-vignette';
  root.setAttribute('aria-label', 'Lattice 播放队列封面墙');
  root.hidden = true;
  root.style.zIndex = '20';
  root.innerHTML = '<div class="lattice-field" tabindex="0"><div class="lattice-world"></div></div><p class="mono-lattice-empty" role="status">播放队列为空</p><button type="button" class="lattice-back" aria-label="返回 Bravais" title="返回 Bravais"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button><button type="button" class="lattice-back mono-lattice-locate" aria-label="定位当前歌曲" title="定位当前歌曲"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/></svg></button>';
  const settingsButton = document.createElement('button');
  settingsButton.type = 'button'; settingsButton.id = 'folia-lattice-gear';
  settingsButton.setAttribute('aria-label','Bravais 设置');
  settingsButton.title = 'Bravais 设置';
  settingsButton.onclick = onOpenSettings;
  root.append(settingsButton);
  document.body.append(root);
  const field = root.querySelector('.lattice-field'), world = root.querySelector('.lattice-world');
  const back = root.querySelector('.lattice-back'), locate = root.querySelector('.mono-lattice-locate');
  const empty = root.querySelector('.mono-lattice-empty');
  const paintLocator = mountSongLocator(locate, () => focusNow(false));
  const chrome = createLatticePlayer({previous, next, canPrevious, canNext, modeAction, onSeek, openPlayer, canOpenPlayer, favoriteAction, playlistAction, loadLyrics});
  let followedPath = null;
  const metrics = LATTICE_METRICS;
  const scene = document.getElementById('scene'), transport = document.getElementById('transport');
  const transportSlot = document.createComment('Bravais transport');
  const handoff = createLatticeHandoff(root, scene);
  let cards = [], views = new Map(), origin, frame = 0, active, pointer, dragged = false, x = 0, y = 0, scale = .64;
  const queueIndex = () => cards.findIndex(card => isCurrent(card));
  const schedule = () => { if (!root.hidden && !frame) frame = requestAnimationFrame(render); };
  let pan;
  function focusNow(instant = false) {
    const index = queueIndex();
    if (index < 0) return;
    const geometry = getLatticeGeometry(cards.length, metrics);
    const w = field.clientWidth / scale, h = field.clientHeight / scale;
    const target = locateNearestInstance(geometry, cards.length, index, {x:x+w/2,y:y+h/2}, metrics);
    if (target) focusTile(target, instant);
  }
  function focusTile(target, instant = false) {
    active = target;
    const geometry = getLatticeGeometry(cards.length, metrics);
    const expanded = layoutExpandedBlock(geometry, cards.length, target, metrics).get(target.instanceId) ?? target;
    const face = getLatticeExpandedFace(expanded);
    const tx = face.x + face.width/2 - field.clientWidth/(2*scale);
    const ty = face.y + face.height/2 - field.clientHeight/(2*scale);
    pan = undefined;
    if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) { x = tx; y = ty; }
    else if (Math.hypot(tx - x, ty - y) > .5) pan = { x, y, tx, ty, at: performance.now() };
    schedule();
  }
  function play(index, toggle = true) {
    if (isCurrent(cards[index])) { if (toggle) onToggle(); }
    else if (cards[index]) onPlay(cards[index]);
  }
  function render() {
    frame = 0;
    const w = field.clientWidth, h = field.clientHeight;
    if (!w || !h || root.hidden) return;
    const nextScale = getLatticeWallScale(w);
    if (nextScale !== scale) {
      x += (w / scale - w / nextScale) / 2;
      y += (h / scale - h / nextScale) / 2;
      scale = nextScale;
    }
    const now = queueIndex();
    const currentPath = now >= 0 ? cards[now].raw?.path : null;
    if (currentPath !== followedPath) {
      const first = !followedPath;
      followedPath = currentPath;
      if (currentPath) focusNow(first);
    }
    if (pan) {
      const t = Math.min(1, (performance.now() - pan.at) / 420), progress = revealEase(t);
      x = pan.x + (pan.tx - pan.x) * progress;
      y = pan.y + (pan.ty - pan.y) * progress;
      if (t < 1) schedule();
      else pan = undefined;
    }
    world.style.transform = formatWorldTransform(-x * scale, -y * scale, scale);
    empty.hidden = cards.length > 0;
    paintLocator(now >= 0);
    const geometry = getLatticeGeometry(cards.length, metrics);
    const displayed = layoutLattice(geometry, cards.length, { left:x, top:y, right:x+w/scale, bottom:y+h/scale }, 96, metrics);
    const reshaped = active ? layoutExpandedBlock(geometry, cards.length, active, metrics) : new Map();
    const live = new Set();
    for (const item of displayed) {
      const card = cards[item.queueIndex];
      const key = item.instanceId, r = reshaped.get(key) ?? item;
      if (!card) continue;
      live.add(key);
      let view = views.get(key);
      if (!view || view.card !== card) {
        view?.tile.remove();
        const tile = document.createElement('article');
        tile.className = 'lattice-poster'; tile.tabIndex = 0;
        tile.innerHTML = '<img alt="" draggable="false"><span class="lattice-poster-shade"></span><span class="lattice-poster-badge is-index"></span><span class="lattice-poster-copy"><strong></strong><small></small></span><span class="lattice-poster-tint"></span><span class="lattice-poster-lights-out" aria-hidden="true"></span>';
        tile.querySelector('strong').textContent = card.title;
        tile.querySelector('small').textContent = card.subtitle;
        tile.querySelector('.lattice-poster-badge').textContent = String(item.queueIndex + 1).padStart(2, '0');
        const player = chrome.mount(tile, card, () => play(item.queueIndex));
        tile.onclick = () => {
          if (dragged) return;
          if (active?.instanceId === key) { active = undefined; pan = undefined; schedule(); }
          else focusTile(item);
          cancelAnimationFrame(frame); frame = 0; render();
        };
        tile.ondblclick = event => { if (!event.target.closest("button,input") && !dragged) play(item.queueIndex, false); };
        tile.onkeydown = event => {
          if (event.target !== tile || !['Enter', ' '].includes(event.key)) return;
          event.preventDefault(); event.stopPropagation();
          if (active?.instanceId === key) play(item.queueIndex);
          else { focusTile(item); cancelAnimationFrame(frame); frame = 0; render(); }
        };
        world.append(tile); view = { tile, card, player }; views.set(key, view);
      }
      const { tile, player } = view;
      const expanded = active?.instanceId === key;
      tile.classList.toggle('is-current', item.queueIndex === now);
      tile.classList.toggle('is-played', now >= 0 && item.queueIndex < now);
      tile.classList.toggle('is-expanded', expanded);
      tile.setAttribute('role', expanded ? 'group' : 'button');
      const face = expanded ? getLatticeExpandedFace(r) : r;
      player.update(expanded, item.queueIndex === now, item.queueIndex, face.height);
      tile.style.transform = 'translate3d(' + face.x + 'px,' + face.y + 'px,0)';
      tile.style.width = face.width + 'px'; tile.style.height = face.height + 'px';
    }
    for (const [key, view] of views) if (!live.has(key)) { view.tile.remove(); views.delete(key); }
    onArtwork();
  }
  function finishClose() {
    if (root.hidden) return;
    root.hidden = true; pointer = undefined; active = undefined; pan = undefined;
    cancelAnimationFrame(frame); frame = 0;
    if (transportSlot.isConnected) transportSlot.replaceWith(transport);
    if (scene) scene.inert = false;
    onVisibilityChange?.(false);
    views.clear(); world.replaceChildren(); onArtwork();
    origin?.focus({ preventScroll: true });
  }
  function close() {
    if (root.hidden || handoff.busy) return;
    root.inert = true;
    void handoff.run(false, { pitch: (metrics.cellSize + metrics.gap) * scale, finish: () => { root.inert = false; finishClose(); } });
  }
  back.onclick = close;
  field.onwheel = event => {
    if (event.ctrlKey) return;
    event.preventDefault();
    pan = undefined;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? field.clientHeight : 1;
    x += (event.shiftKey ? event.deltaY : event.deltaX) * unit / scale;
    if (!event.shiftKey) y += event.deltaY * unit / scale;
    schedule();
  };
  field.onpointerdown = event => { if (event.button === 0) { pan = undefined; dragged = false; pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }; } };
  field.onpointermove = event => {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (!dragged && Math.hypot(dx,dy) < 5) return;
    if (!dragged) { dragged = true; field.setPointerCapture(event.pointerId); }
    x -= dx / scale; y -= dy / scale;
    pointer.x = event.clientX; pointer.y = event.clientY; schedule();
  };
  field.onlostpointercapture = field.onpointercancel = field.onpointerup = () => { pointer = undefined; };
  root.onkeydown = event => {
    if (event.key === 'Escape') { event.stopPropagation(); if (active) { pan = undefined; active = undefined; schedule(); } else close(); return; }
    const step = { ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1] }[event.key];
    if (step && !transport?.contains(event.target)) { event.preventDefault(); pan = undefined; x += step[0] * 120 / scale; y += step[1] * 120 / scale; schedule(); }
  };
  const resize = new ResizeObserver(schedule); resize.observe(field);
  return {
    open(button) {
      if (!root.hidden) return;
      origin = button; root.hidden = false;
      onVisibilityChange?.(true);
      if (transport?.isConnected) { transport.before(transportSlot); root.append(transport); }
      if (scene) scene.inert = true;
      scale = getLatticeWallScale(field.clientWidth);
      root.inert = true;
      focusNow(true); cancelAnimationFrame(frame); frame = 0; render();
      void handoff.run(true, { pitch: (metrics.cellSize + metrics.gap) * scale,
        align(shift) { x -= shift.x / scale; y -= shift.y / scale; cancelAnimationFrame(frame); frame = 0; render(); },
      }).finally(() => { if (!root.hidden && root.isConnected) { root.inert = false; field.focus({ preventScroll: true }); } });
    },
    update(snapshot, resolveTrack) {
      if (!Array.isArray(snapshot?.tracks)) return;
      const previousByPath = new Map(cards.map(card => [card.raw?.path,card]));
      cards = snapshot.tracks.map(resolveTrack).filter(Boolean).map(track => {
        const next = trackCard(track), previous = previousByPath.get(track.path);
        if (!previous || ['id','title','subtitle','artwork','coverVersion'].some(key => previous[key] !== next[key])) return next;
        previous.raw = track;
        return previous;
      });
      if (active && !cards[active.queueIndex]) active = undefined;
      if (active === undefined || !cards.some(card => card.raw?.path === followedPath)) followedPath = null;
      schedule();
    },
    setLightsOut(off) { root.classList.toggle('is-lights-out', off); },
    setPosterTint(on) { root.classList.toggle('has-poster-tint', on); },
    setAppearanceLevels(brightness,tint) {
      root.style.setProperty('--folia-open-brightness', String(brightness));
      root.style.setProperty('--folia-tint-level', String(tint));
      root.toggleAttribute('data-folia-dim-lit-wall',brightness < 1);
    },
    paintClock: chrome.paintClock,
    refresh: schedule, settingsButton,
    refreshLyrics() { chrome.invalidateLyrics(); schedule(); },
    get visible() { return !root.hidden; },
    get artwork() { return views.values(); },
    dispose() { handoff.dispose(); finishClose(); resize.disconnect(); root.remove(); },
  };
}
