// The layout and interaction timings adapt Folia's FloatingPlayerControls,
// CapsuleQuickActions and ProgressBar (AGPL-3.0); Mono owns the actual commands.
export const FOLIA_TRANSPORT_TIMINGS = Object.freeze({ hover: 20, leave: 100, dwell: 250, touch: 4000 });
const svg = (body, fill = 'none') => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="' + fill +
  '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
const line = d => svg('<path d="' + d + '"/>');
const icons = {
  play: svg('<path d="M7 4.5v15l12-7.5z"/>', 'currentColor'),
  pause: svg('<path d="M7 5h3v14H7zm7 0h3v14h-3z"/>', 'currentColor'),
  previous: line('m15 18-6-6 6-6'),
  next: line('m9 18 6-6-6-6'),
  repeat: line('m17 2 4 4-4 4m4-4H7a4 4 0 0 0-4 4m4 12-4-4 4-4m-4 4h14a4 4 0 0 0 4-4'),
  repeatOne: line('m17 2 4 4-4 4m4-4H7a4 4 0 0 0-4 4m4 12-4-4 4-4m-4 4h14a4 4 0 0 0 4-4m-11-3 2-1v5'),
  shuffle: line('m18 3 3 3-3 3m0 6 3 3-3 3M3 6h3c4 0 5 12 9 12h6M3 18h3c4 0 5-12 9-12h6'),
  player: line('M15 3h6v6m0-6-7 7M9 21H3v-6m0 6 7-7'),
  locate: line('M12 2v4m0 12v4M2 12h4m12 0h4m-3 0a7 7 0 1 1-14 0 7 7 0 0 1 14 0z'),
  queue: line('M4 6h16M4 12h12M4 18h8m4-3 4 3-4 3z'),
  star: line('m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z'),
  like: line('M20.8 8A4.5 4.5 0 0 0 12 6.8 4.5 4.5 0 0 0 3.2 8c0 4 4.5 7.8 8.8 11 4.3-3.2 8.8-7 8.8-11z'),
  mute: line('M3 9v6h4l5 4V5L7 9zM16 9l6 6m0-6-6 6'),
  volume: line('M3 9v6h4l5 4V5L7 9zm13-1a5 5 0 0 1 0 8m2-11a9 9 0 0 1 0 14'),
  lyrics: line('M5 6h14M5 10h10M5 14h7M5 18h10m3-8v8l3-2v-4z'),
  list: line('M6 6h14M6 12h14M6 18h14M3 6h.01M3 12h.01M3 18h.01'),
  back: line('M11 5l-7 7 7 7m-7-7h16'),
  command: line('M9 7V6a2 2 0 1 0-2 2h10a2 2 0 1 0-2-2v12a2 2 0 1 0 2-2H7a2 2 0 1 0 2 2z'),
};

export function formatTransportTime(seconds) {
  const value = Number(seconds);
  const elapsed = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return String(Math.floor(elapsed / 60)).padStart(2, '0') + ':' + String(elapsed % 60).padStart(2, '0');
}
export function transportPercent(position, duration) {
  const max = Number(duration);
  const value = Number(position);
  return Number.isFinite(max) && max > 0 && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value / max)) * 100 : 0;
}
const make = (tag, cls) => {
  const element = document.createElement(tag);
  element.className = cls;
  return element;
};
function setButton(node, label, icon) {
  if (node.title !== label) {
    node.title = label;
    node.setAttribute('aria-label', label);
  }
  if (icons[icon] && node.dataset.foliaIcon !== icon) {
    node.dataset.foliaIcon = icon;
    node.innerHTML = icons[icon];
  }
}

export function mountFoliaTransport(footer, { actions = [], report, openTitle } = {}) {
  const prior = footer.querySelector('#previous'), play = footer.querySelector('#pause'), next = footer.querySelector('#next');
  const position = footer.querySelector('#position'), seek = footer.querySelector('#seek'), duration = footer.querySelector('#duration');
  const main = make('div', 'folia-capsule-main');
  const titleNav = make('div', 'folia-capsule-title-nav');
  const title = make('button', 'folia-capsule-title');
  title.type = 'button';
  const progress = make('div', 'folia-capsule-progress');
  const slots = make('div', 'folia-capsule-slots');
  const toolbar = make('div', 'folia-capsule-toolbar');
  const toolbarButtons = make('div', 'folia-capsule-toolbar-buttons');
  toolbarButtons.setAttribute('role', 'group');
  toolbarButtons.setAttribute('aria-label', '播放快捷操作');
  const rail = make('span', 'folia-capsule-rail');
  const fill = make('span', 'folia-capsule-fill');
  fill.setAttribute('aria-hidden', 'true');
  rail.append(fill, seek);
  titleNav.append(prior, title, next);
  progress.append(position, rail, duration);
  main.append(play, titleNav, progress, slots);
  toolbar.append(toolbarButtons);
  footer.classList.add('folia-player-capsule');
  footer.tabIndex = 0;
  footer.replaceChildren(toolbar, main);
  for (const node of [prior, play, next]) node.type = 'button';
  setButton(prior, '上一首', 'previous');
  setButton(next, '下一首', 'next');

  let expanded = false, quick = false, mouse = false, keyboard = false, touch = false, blockedFocus = false;
  let openTimer, closeTimer, dwellTimer, touchTimer;
  let state = {}, previewDirection, seeking = false;
  const descriptors = new Map(), slotNodes = new Map();
  const listeners = new AbortController();
  const listen = (node, type, callback) => node.addEventListener(type, callback, { signal: listeners.signal });
  function toggleQuick(shown) {
    quick = Boolean(shown && expanded && toolbarButtons.childElementCount);
    footer.classList.toggle('shows-capsule-quick', quick);
    toolbar.inert = !quick;
  }
  function toggleExpanded(shown) {
    expanded = Boolean(shown);
    footer.classList.toggle('is-capsule-expanded', expanded);
    footer.setAttribute('aria-expanded', String(expanded));
    play.inert = titleNav.inert = slots.inert = !expanded;
    if (!expanded) toggleQuick(false);
  }
  function clearHover() {
    clearTimeout(openTimer); clearTimeout(closeTimer); clearTimeout(dwellTimer);
  }
  function beginHover() {
    if (mouse) return;
    mouse = true;
    clearHover();
    openTimer = setTimeout(() => {
      toggleExpanded(true);
      if (!quick) dwellTimer = setTimeout(() => toggleQuick(true), FOLIA_TRANSPORT_TIMINGS.dwell);
    }, FOLIA_TRANSPORT_TIMINGS.hover);
  }
  function leaveHover() {
    mouse = false;
    clearHover();
    if (!keyboard && !touch) closeTimer = setTimeout(() => toggleExpanded(false), FOLIA_TRANSPORT_TIMINGS.leave);
  }
  function endTouch() {
    touch = false;
    clearTimeout(touchTimer);
    if (!mouse && !keyboard) toggleExpanded(false);
  }
  function revealTouch() {
    if (!state.canPlay) return;
    touch = true;
    clearTimeout(touchTimer);
    toggleExpanded(true);
    toggleQuick(true);
    touchTimer = setTimeout(endTouch, FOLIA_TRANSPORT_TIMINGS.touch);
  }
  function paintProgress() {
    rail.style.setProperty('--folia-seek-pct', transportPercent(seek.value, seek.max) + '%');
    rail.classList.toggle('is-seek-disabled', seek.disabled);
  }

  listen(footer, 'pointerenter', event => { if (event.pointerType !== 'touch') beginHover(); });
  listen(footer, 'pointerleave', event => { if (event.pointerType !== 'touch') leaveHover(); });
  listen(footer, 'pointerdown', event => { if (event.pointerType === 'touch') revealTouch(); });
  listen(document, 'pointerdown', event => { if (touch && !footer.contains(event.target)) endTouch(); });
  listen(footer, 'focusin', () => {
    if (blockedFocus || mouse || touch) return;
    keyboard = true;
    clearHover();
    toggleExpanded(true);
    toggleQuick(true);
  });
  listen(footer, 'focusout', event => {
    if (!footer.contains(event.relatedTarget)) {
      keyboard = false;
      if (!touch && !mouse) toggleExpanded(false);
    }
  });
  listen(footer, 'keydown', event => {
    if (event.key !== 'Escape' || !expanded) return;
    event.preventDefault();
    event.stopPropagation();
    clearHover();
    endTouch();
    keyboard = false;
    blockedFocus = true;
    footer.focus({ preventScroll: true });
    blockedFocus = false;
    toggleExpanded(false);
  });
  listen(seek, 'pointerdown', () => { if (!seek.disabled) seeking = true; });
  listen(seek, 'input', () => { seeking = !seek.disabled; paintProgress(); });
  for (const type of ['change','pointerup','pointercancel','blur']) listen(seek,type,() => { seeking = false; });
  listen(title, 'click', event => {
    if (!state.canOpenTitle || !expanded || !openTitle) return;
    event.stopPropagation();
    void Promise.resolve().then(openTitle).catch(error => report?.(error));
  });
  function paintTitle() {
    const other = previewDirection === 'previous' ? state.previousTitle : previewDirection === 'next' ? state.nextTitle : '';
    const name = state.title || '未播放';
    title.textContent = other || name;
    title.disabled = !state.canOpenTitle || !openTitle;
    title.title = title.disabled ? name : '打开歌词页：'+name;
    title.setAttribute('aria-label',title.title);
    title.classList.toggle('is-preview-title', Boolean(other));
  }
  for (const [arrow, direction] of [[prior, 'previous'], [next, 'next']]) {
    const peek = () => { if (!arrow.disabled) { previewDirection = direction; paintTitle(); } };
    const reset = () => { if (previewDirection === direction) { previewDirection = undefined; paintTitle(); } };
    listen(arrow, 'pointerenter', peek);
    listen(arrow, 'pointerleave', reset);
    listen(arrow, 'focus', peek);
    listen(arrow, 'blur', reset);
  }

  function setActions(values) {
    const known = new Set();
    for (const action of values) {
      if (!action?.id || !action.label || typeof action.run !== 'function' || !icons[action.icon]) continue;
      const { id, label, icon } = action;
      known.add(id);
      descriptors.set(id, action);
      let node = slotNodes.get(id);
      if (!node) {
        node = make('button', 'folia-capsule-action');
        node.type = 'button';
        node.dataset.capsuleAction = id;
        listen(node, 'click', event => {
          event.stopPropagation();
          const current = descriptors.get(id);
          if (!current?.disabled) void Promise.resolve().then(() => current?.run(node)).catch(error => report?.(error));
        });
        slotNodes.set(id, node);
      }
      setButton(node, label, icon);
      node.disabled = Boolean(action.disabled);
      if (action.active == null) node.removeAttribute('aria-pressed');
      else node.setAttribute('aria-pressed', String(Boolean(action.active)));
      const target = action.slot ? slots : toolbarButtons;
      if (action.leading) { if (target.firstElementChild !== node) target.prepend(node); }
      else if (node.parentElement !== target) target.append(node);
    }
    for (const [id, node] of slotNodes) if (!known.has(id)) { node.remove(); slotNodes.delete(id); descriptors.delete(id); }
    footer.style.setProperty('--folia-slot-count', slots.childElementCount);
    if (expanded && (quick || touch || keyboard)) toggleQuick(true);
  }

  function update(nextState = {}) {
    state = { ...state, ...nextState };
    paintTitle();
    play.disabled = !state.canPlay;
    prior.hidden = prior.disabled = !state.canPrevious;
    next.hidden = next.disabled = !state.canNext;
    setButton(play, state.isPlaying ? '暂停' : '继续播放', state.isPlaying ? 'pause' : 'play');
    setButton(prior, state.previousTitle ? '上一首：' + state.previousTitle : '上一首', 'previous');
    setButton(next, state.nextTitle ? '下一首：' + state.nextTitle : '下一首', 'next');
    paintProgress();
  }

  update();
  setActions(actions);
  return {
    update, setActions, paintProgress,
    get seeking() { return seeking; },
    dispose() {
      listeners.abort();
      clearHover(); clearTimeout(touchTimer);
    },
  };
}
