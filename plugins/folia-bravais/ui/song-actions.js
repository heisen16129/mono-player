// Adapts Folia BravaisFocusCardBody and BravaisTileQuickActions to Mono's isolated page.
// Unavailable native capabilities are omitted instead of rendering inactive quick actions.
import { queueTrack } from './model.js';
import { showPlaylistPicker } from './playlist-picker.js';

const icon = path => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>';
const icons = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 4.1a1.1 1.1 0 0 1 1.7-.9l13.1 7.9a1.1 1.1 0 0 1 0 1.8L6.7 20.8a1.1 1.1 0 0 1-1.7-.9z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 6h4v12H7zm6 0h4v12h-4z"/></svg>',
  enter: icon('M15 3h6v6m0-6-7 7M9 21H3v-6m0 6 7-7'),
  plus: icon('M12 5v14M5 12h14'),
  check: icon('m5 12 4 4L19 6'),
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
  star: icon('m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z'),
  close: icon('m6 6 12 12M18 6 6 18'),
};

function button(id, label, svg, click, className = 'bravais-chrome-button is-icon') {
  const value = document.createElement('button');
  value.type = 'button';
  value.className = className;
  value.dataset.bravaisAction = id;
  value.setAttribute('aria-label', label);
  value.title = label;
  value.innerHTML = svg;
  value.onclick = event => { event.stopPropagation(); click(value); };
  value.ondblclick = event => event.stopPropagation();
  return value;
}

const pathKey = path => {
  if (typeof path !== 'string' || !path) return null;
  return /^[a-z]:[\\/]|^\\\\/i.test(path) ? path.replaceAll('\\', '/').toLowerCase() : path;
};
const has = (handle, method) => !!handle && Object.hasOwn(handle.descriptor?.methods ?? {}, method);
const sameTrack = (a, b) => !!a && !!b && ((a.id != null && a.id === b.id) || (pathKey(a.path) && pathKey(a.path) === pathKey(b.path)));

export function createSongActions({ open, playCard, trackPlayback, format, report, enterPlayback, canEnterPlayback, playlistCover, reportPlaylist = report, changed }) {
  const tileState = new WeakMap();
  const busy = new Set();
  let queue, favorite, playlist, queueVersion = 0, favoriteVersion = 0;
  let queuePaths = new Set(), favorites = [], picker, lastPlaylist, queueRefreshTimer, menuOpen;
  function withinMenu(target) {
    return menuOpen?.wrap.contains(target) || menuOpen?.menu.contains(target);
  }
  function outsideMenu(event) {
    if (!withinMenu(event.target)) closeMenu();
  }
  function followMenu(state) {
    if (menuOpen !== state) return;
    const { more, menu, wrap } = state;
    if (!more.isConnected || wrap.hidden) { closeMenu(); return; }
    const anchor = more.getBoundingClientRect();
    const width = menu.offsetWidth, height = menu.offsetHeight;
    const edge = 8, gap = 6;
    const left = Math.round(Math.max(edge, Math.min(anchor.right-width, innerWidth-width-edge)));
    const top = Math.round(Math.max(edge, anchor.bottom+gap+height <= innerHeight-edge
      ? anchor.bottom+gap : anchor.top-gap-height));
    if (left !== state.left) { menu.style.left = left+'px'; state.left = left; }
    if (top !== state.top) { menu.style.top = top+'px'; state.top = top; }
    state.frame = requestAnimationFrame(() => followMenu(state));
  }
  function closeMenu(restoreFocus = false) {
    if (!menuOpen) return false;
    const { menu, more, wrap, frame } = menuOpen;
    menuOpen = undefined;
    cancelAnimationFrame(frame);
    document.removeEventListener('pointerdown', outsideMenu, true);
    menu.hidden = true;
    menu.classList.remove('is-screen-menu');
    wrap.append(menu);
    more.setAttribute('aria-expanded', 'false');
    if (restoreFocus && more.isConnected) more.focus({ preventScroll: true });
    return true;
  }
  function applyQueue(snapshot) {
    if (!snapshot) return;
    const inlinePaths = (snapshot.tracks ?? []).flatMap(entry => typeof entry === 'number' ? [] : [entry.path]);
    queuePaths = new Set([...(snapshot.sources ?? []), ...inlinePaths].map(pathKey).filter(Boolean));
    changed?.();
  }
  async function refreshQueue() {
    if (!has(queue, 'readQueue')) return;
    const version = ++queueVersion;
    try {
      const value = await queue.call('readQueue', {});
      if (version === queueVersion) applyQueue(value);
    } catch { /* A missing read grant must not block songs. */ }
  }
  function applyFavorites(snapshot) {
    favorites = Array.isArray(snapshot?.items) ? snapshot.items : [];
    changed?.();
  }
  async function refreshFavorites() {
    if (!has(favorite, 'favorites')) return;
    const version = ++favoriteVersion;
    try {
      const value = await favorite.call('favorites', {});
      if (version === favoriteVersion) applyFavorites(value);
    } catch { /* A missing collection grant must not block songs. */ }
  }
  function isQueued(card) { return queuePaths.has(pathKey(card.raw?.path)); }
  async function enqueue(card, next) {
    const track = queueTrack(card);
    const key = pathKey(track?.path);
    const method = next ? 'insertNext' : 'append';
    if (!key || busy.has(key) || trackPlayback(card).current || !has(queue, method)) return;
    busy.add(key);
    changed?.();
    try {
      const updated = await queue.call(method, { track });
      queueVersion++;
      applyQueue(updated);
    } catch (error) { report?.(error); }
    finally { busy.delete(key); changed?.(); }
  }
  async function toggleFavorite(card) {
    const track = queueTrack(card);
    const key = 'favorite:' + pathKey(track?.path);
    if (!track || busy.has(key)) return;
    const entry = favorites.find(item => sameTrack(item.track, card.raw));
    if (!has(favorite, entry ? 'removeFavorite' : 'addFavorite')) return;
    busy.add(key);
    changed?.();
    try {
      const updated = await favorite.call(entry ? 'removeFavorite' : 'addFavorite', entry ? { id: entry.id } : { track });
      favoriteVersion++;
      applyFavorites(updated);
    } catch (error) { report?.(error); }
    finally { busy.delete(key); changed?.(); }
  }
  function canChoosePlaylist(card) {
    return Boolean(card?.raw?.path) && (has(favorite,'addFavorite') ||
      (has(playlist,'playlists') && (has(playlist,'editPlaylistTracks') || has(playlist,'createPlaylist'))));
  }
  function choosePlaylist(card, origin) {
    const track = queueTrack(card);
    if (!track || !canChoosePlaylist(card) || picker?.open) return;
    const saved = playlist, liked = favorite;
    picker = showPlaylistPicker({
      card, origin, cover:playlistCover?.(card,origin), tried:lastPlaylist,
      async load() {
        const list = has(saved,'playlists') ? await saved.call('playlists', {}) : [];
        if (!Array.isArray(list)) throw new Error('Mono 返回的歌单列表无效');
        const rows = list.filter(item => typeof item.id === 'string' && item.id).map(item => ({
          id:item.id, name:item.name || '未命名歌单',
          count:item.statistics?.count ?? item.trackIds?.length ?? item.tracks?.length ?? 0,
          unavailable:!has(saved,'editPlaylistTracks'),
          note:(item.trackIds?.includes(card.id) || item.tracks?.some(track => sameTrack(track,card.raw))) ? '已在歌单中' : '',
        }));
        if (has(liked,'addFavorite')) rows.unshift({
          id:'@liked', name:'我喜欢的音乐', count:favorites.length, liked:true,
          note:favorites.some(item => sameTrack(item.track,card.raw)) ? '已喜欢' : '',
        });
        return rows;
      },
      async select(row) {
        if (row.liked) {
          if (!favorites.some(item => sameTrack(item.track,card.raw))) {
            const updated = await liked.call('addFavorite',{track}, {timeoutMs:30000});
            favoriteVersion++; applyFavorites(updated);
          }
        } else if (row.note !== '已在歌单中') {
          await saved.call('editPlaylistTracks',{ id:row.id, tracks:[track], add:true }, {timeoutMs:30000});
        }
        lastPlaylist = row.id;
      },
      create: has(saved,'createPlaylist') ? async name => {
        await saved.call('createPlaylist',{name,tracks:[track],cover:null},{timeoutMs:30000});
      } : undefined,
      onClose(dialog) { if (picker === dialog) picker = undefined; },
      onError: reportPlaylist ?? (() => {}),
    });
  }
  function makeLinks(card) {
    const links = document.createElement('span');
    links.className = 'bravais-focus-links';
    links.hidden = true;
    const push = (label, id, action) => {
      if (!label) return;
      if (links.childNodes.length) {
        const dot = document.createElement('i');
        dot.textContent = '·';
        links.append(dot);
      }
      if (action) {
        const link = button(id, label, '', action, 'bravais-focus-link');
        link.textContent = label;
        links.append(link);
      } else {
        const text = document.createElement('span');
        text.textContent = label;
        links.append(text);
      }
    };
    const raw = card.raw ?? {};
    for (const artist of (Array.isArray(raw.artist) ? raw.artist : [raw.artist])) {
      const name = typeof artist === 'string' ? artist.trim() : '';
      if (name) push(name, 'open-artist', () => open({ kind: 'artist', key: name, title: name }));
    }
    const album = typeof raw.album === 'string' ? raw.album.trim() : '';
    if (album) push(album, 'open-album', () => open({ kind: 'album', key: album, title: album,
      subtitle: card.subtitle, artwork: card.artwork, artId: card.artId, coverVersion: card.coverVersion }));
    if (Number(raw.duration) > 0) push(format(raw.duration));
    return links;
  }
  function attach(tile, card, copy, subtitle) {
    if (card.kind !== 'track') return;
    const links = makeLinks(card);
    const actions = document.createElement('span');
    actions.className = 'bravais-focus-actions';
    actions.hidden = true;
    const play = button('play', '播放 ' + card.title, icons.play, () => void playCard(card));
    const enter = button('enter', '打开 Mono 歌词页', icons.enter, () => {
      if (canEnterPlayback?.() && trackPlayback(card).current) void Promise.resolve().then(enterPlayback).catch(report);
    });
    const queueButton = button('enqueue', '加入队列', '', () => void enqueue(card, isQueued(card)), 'bravais-chrome-button');
    const quick = document.createElement('span');
    quick.className = 'bravais-tile-quick';
    const save = button('save-to-playlist', '收藏到歌单', icons.star, origin => void choosePlaylist(card, origin));
    quick.append(save);

    // Scratchpad has no Mono equivalent. Keep the native favorite and queue actions under More.
    const wrap = document.createElement('span');
    wrap.className = 'bravais-focus-more';
    const menu = document.createElement('span');
    menu.className = 'bravais-focus-menu';
    menu.hidden = true;
    const more = button('more', '更多', icons.more, () => {
      const alreadyOpen = menuOpen?.menu === menu;
      closeMenu();
      if (alreadyOpen) return;
      menuOpen = { wrap, menu, more };
      document.addEventListener('pointerdown', outsideMenu, true);
      menu.classList.add('is-screen-menu');
      document.body.append(menu);
      menu.hidden = false;
      followMenu(menuOpen);
      more.setAttribute('aria-expanded', 'true');
      menu.querySelector('button:not([hidden]):not(:disabled)')?.focus({ preventScroll: true });
    }, 'bravais-chrome-button bravais-focus-more-toggle');
    more.setAttribute('aria-expanded', 'false');
    const entry = (id, label, run) => {
      const item = button(id, label, '', () => { closeMenu(true); run(); }, '');
      item.textContent = label;
      return item;
    };
    const next = entry('queue-next', '下一首播放', () => void enqueue(card, true));
    const like = entry('favorite', '添加到喜欢', () => void toggleFavorite(card));
    menu.append(like, next);
    wrap.append(more, menu);
    wrap.onfocusout = menu.onfocusout = event => {
      if (menuOpen?.menu === menu && !withinMenu(event.relatedTarget)) closeMenu();
    };
    wrap.onclick = menu.onclick = event => event.stopPropagation();
    actions.append(play, enter, queueButton);
    copy.append(links, actions);
    tile.append(quick, wrap);
    tileState.set(tile, { play, enter, queueButton, actions, subtitle, links, quick, next, like, save, wrap, menu });
    sync(tile, card, false);
  }
  function sync(tile, card, expanded = tile.classList.contains('is-expanded')) {
    const ui = tileState.get(tile);
    if (!ui) return;
    const { current, playing } = trackPlayback(card);
    const queueKey = pathKey(card.raw?.path);
    const queued = isQueued(card);
    const favoriteItem = favorites.find(item => sameTrack(item.track, card.raw));
    const playback = playing ? 'pause' : current ? 'resume' : 'play';
    tile.classList.toggle('is-current', current && expanded);
    tile.classList.toggle('is-light-current', current);
    ui.actions.hidden = !expanded;
    ui.subtitle.hidden = !!(expanded && ui.links.childElementCount);
    ui.links.hidden = !expanded || !ui.links.childElementCount;
    if (ui.play.dataset.action !== playback) {
      ui.play.dataset.action = playback;
      const label = (playing ? '暂停 ' : current ? '继续播放 ' : '播放 ') + card.title;
      ui.play.setAttribute('aria-label', label);
      ui.play.title = label;
      ui.play.innerHTML = playing ? icons.pause : icons.play;
    }
    ui.enter.hidden = !(current && enterPlayback && canEnterPlayback?.());
    ui.queueButton.hidden = !queueKey || !has(queue, 'append');
    ui.queueButton.disabled = current || busy.has(queueKey);
    const queueLabel = queued || current ? '已在队列' : '加入队列';
    const hover = queued && !current && has(queue, 'insertNext');
    const queueState = queueLabel + ':' + hover;
    if (ui.queueButton.dataset.state !== queueState) {
      ui.queueButton.dataset.state = queueState;
      ui.queueButton.classList.toggle('has-hover-label', hover);
      ui.queueButton.removeAttribute('aria-label');
      ui.queueButton.title = hover ? '插入队列' : queueLabel;
      const display = (queued || current ? icons.check : icons.plus) + queueLabel;
      ui.queueButton.innerHTML = hover ? '<span class="bravais-enqueue-labels"><span class="bravais-enqueue-rest">' +
        display + '</span><span class="bravais-enqueue-hover">' + icons.plus + '插入队列</span></span>' : display;
    }
    ui.next.hidden = !queueKey || current || !has(queue, 'insertNext');
    ui.next.disabled = busy.has(queueKey);
    ui.like.hidden = !queueKey || !has(favorite, favoriteItem ? 'removeFavorite' : 'addFavorite');
    ui.like.disabled = busy.has('favorite:' + queueKey);
    const label = favoriteItem ? '从喜欢中移除' : '添加到喜欢';
    if (ui.like.title !== label) {
      ui.like.textContent = label;
      ui.like.title = label;
      ui.like.setAttribute('aria-label', label);
    }
    ui.like.setAttribute('aria-pressed', String(Boolean(favoriteItem)));
    ui.save.hidden = !canChoosePlaylist(card);
    ui.wrap.hidden = !expanded || (ui.next.hidden && ui.like.hidden);
    if (ui.wrap.hidden && menuOpen?.menu === ui.menu) closeMenu();
    ui.quick.hidden = ui.save.hidden;
    ui.quick.dataset.beside = ui.wrap.hidden ? '' : 'more';
  }
  return {
    attach, sync, closeMenu, refreshQueue, refreshFavorites,
    favoriteAction(card) {
      if (!card?.raw?.path) return;
      const selected = favorites.some(item => sameTrack(item.track, card.raw));
      if (!has(favorite, selected ? 'removeFavorite' : 'addFavorite')) return;
      return { selected, busy: busy.has('favorite:' + pathKey(card.raw.path)), run: () => { void toggleFavorite(card); } };
    },
    playlistAction(card, origin) {
      if (canChoosePlaylist(card)) {
        return () => { void choosePlaylist(card, origin); };
      }
    },
    onQueueChanged() {
      clearTimeout(queueRefreshTimer);
      // Bulk album additions emit one invalidation per track. Read only after they settle.
      queueRefreshTimer = setTimeout(() => { queueRefreshTimer = undefined; void refreshQueue(); }, 90);
    },
    dispose() {
      closeMenu();
      clearTimeout(queueRefreshTimer);
      queueVersion++;
      favoriteVersion++;
      queue = favorite = playlist = undefined;
      picker?.close();
    },
    setQueue(handle, { read = true } = {}) { queue = handle; if (read) void refreshQueue(); changed?.(); },
    acceptQueue: applyQueue,
    setPlaylist(handle) { playlist = handle; changed?.(); },
    setFavorite(handle) { favorite = handle; void refreshFavorites(); changed?.(); },
  };
}
