import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.dirname(fileURLToPath(import.meta.url));
const browser = process.env.MONO_TEST_BROWSER;
if (!browser || !process.env.MONO_TEST_BROWSER_PROFILE) throw new Error('Set MONO_TEST_BROWSER and a fresh MONO_TEST_BROWSER_PROFILE');
const manifest = JSON.parse(await readFile(path.join(root, 'dist/manifest.json'), 'utf8'));
const declaredServices = manifest.modules[0].requires.map(item => item.serviceId);
const screenshot = process.env.MONO_PREVIEW_SCREENSHOT;
const nativeSettings = !process.env.MONO_TEST_LEGACY_SETTINGS;
const reduced = Boolean(process.env.MONO_TEST_REDUCED_MOTION);
const previewArtwork = screenshot ? await Promise.all(['cover.jpg','cover-2.jpg'].map(async file =>
  'data:image/jpeg;base64,' + (await readFile(path.join(root, '../folia/ui', file))).toString('base64'))) : [];
const template = `<!doctype html><meta charset="UTF-8"><body style="margin:0;background:#1a1517"><iframe style="display:block;border:0;width:100vw;height:100vh" sandbox="allow-scripts allow-same-origin"></iframe>
<script>
const frame = document.querySelector('iframe'), calls = [];
let port, published = 0, stateSubscription, queueSubscription, artPending = 0, artPeak = 0;
const libraryId = 'mono.library-host-service', playerId = 'mono.playback-host-service', artId = 'mono.artwork-host-service';
const queued = new Map();
let queueMode = 'repeat';
let liked = [];
const queueId = 'mono.playback-queue-host-service';
const lyricsId = 'mono.local-lyrics-host-service';
const favoriteId = 'mono.favorite-host-service';
const methods = { [favoriteId]: ['favorites','addFavorite','removeFavorite'], [lyricsId]: ['resolve','parseLyrics'], [queueId]: ['readQueue','startQueue','append','insertNext','previous','next','playQueueIndex'], [libraryId]: ['directories', 'statistics', 'listFolderTracks', 'listAlbumTracks', 'listArtistTracks', 'list', 'recent', 'latest'],
  [playerId]: ['readState', 'playTrackById', 'seek', 'pause', 'resume'], [artId]: ['open', 'close'] };
const serviceIds = Object.keys(methods), declared = ${JSON.stringify(declaredServices)};
const track = { id: 91, path: 'D:/music/Sub/test.flac', album: 'Test Album', title: 'Test Song', artist: ['Test Artist'], artwork: 'cache:art', duration: 154 };
const staleTrack = { id: 189, path: 'D:/music/old.flac', title: 'Old Playlist Song' };
const cover = { id: 91, artwork: 'cache:art' };
const otherCover = { id: 92, artwork: 'cache:other' };
const previewArtwork = ${JSON.stringify(previewArtwork)};
const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="orange"/></svg>');
function data(request) {
  if (request.method === 'services.resolve') {
    const serviceId = request.params.serviceId, index = serviceIds.indexOf(serviceId);
    if (!declared.includes(serviceId)) throw new Error('Undeclared service dependency: ' + serviceId);
    return { serviceId, handle: '00000000-0000-4000-8000-00000000000' + index,
      methods: Object.fromEntries(methods[serviceId].map(name => [name, {}])),
      events: { changed: {}, recentChanged: {}, state: {}, queue: {} } };
  }
  if (request.method === 'services.events.subscribe') {
    if (request.params.topic === 'state') stateSubscription = request.params.subscriptionId;
    if (request.params.topic === 'queue') queueSubscription = request.params.subscriptionId;
    return { subscriptionId: request.params.subscriptionId, requiresAck: false };
  }
  if (request.method === 'page.nativeSlot.place') throw Error('Folia must not transmit gear coordinates');
  if (request.method === 'page.settings.entry') {
    check(typeof request.params.visible === 'boolean' && Object.keys(request.params).length === 1, 'settings entry took more than a visibility flag');
    calls.push(['settingsEntry', request.params.visible]);
    return ${nativeSettings};
  }
  if (request.method === 'page.settings.open') {
    check(Object.keys(request.params).length === 0, 'settings action took arguments');
    calls.push(['openSettings']);
    return null;
  }
  if (request.method === 'page.playlist.available') return ${nativeSettings};
  if (request.method === 'page.playlist.open') {
    check(request.params.trackId === 91 && Object.keys(request.params).length === 1, 'native playlist action must send only a local track ID');
    calls.push(['openPlaylist']); return null;
  }
  if (request.method === 'page.playback.available') return true;
  if (request.method === 'page.playback.open') {
    check(Object.keys(request.params).length === 0, 'native lyrics request should not carry a new song or seek position');
    calls.push(['openPlayback']); return null;
  }
  if (request.method !== 'services.call') return null;
  const { method, params } = request.params;
  calls.push([method, params]);
  if (method === 'directories') return ['D:/music'];
  if (method === 'statistics') return { folders: [{ path: 'D:/music', title: 'Music Folder', count: 1, covers: [cover, otherCover, ...Array.from({ length: 28 }, (_, i) => ({ id: 100 + i, artwork: 'cache:extra-' + i }))] }],
    albums: [{ name: 'Test Album', count: 1, cover }], artists:[{name:'Test Artist',count:1}], folderTrackCount: 1 };
  if (['list', 'listFolderTracks', 'listAlbumTracks', 'listArtistTracks'].includes(method)) return [track];
  if (method === 'open') return { id: '10000000-0000-4000-8000-000000000000', url: previewArtwork[params.artwork === 'cache:other' ? 1 : 0] || image };
  if (method === 'startQueue') {
    queued.clear();
    params.tracks.forEach(track => queued.set(track.path, track));
    queueMode = params.playbackMode;
    if (stateSubscription) publishPlayback(params.requestedSource ?? params.tracks[0]?.path, true);
    publishQueue();
  }
  if (method === 'append' || method === 'insertNext') {
    queued.set(params.track.path, params.track);
    publishQueue();
  }
  if (['readQueue','startQueue','append','insertNext'].includes(method)) return { playbackMode: queueMode, tracks: [...queued.values()] };
  if (method === 'resolve') return { defaultFormat:'lrc', lyrics:[{format:'lrc',content:'test lyrics'}] };
  if (method === 'parseLyrics') return [{time:1,text:'First lyric'},{time:8,text:'Playing lyric'},{time:15,text:'Next lyric'}];
  if (method === 'addFavorite') liked = [{ id:'favorite-1', track:params.track }];
  if (method === 'removeFavorite') liked = [];
  if (['favorites','addFavorite','removeFavorite'].includes(method)) return { items:liked };
  if (method === 'readState') return { isPlaying: false, position: 9, duration: 154 };
  return null;
}
function publishQueue() {
  if (queueSubscription) port.postMessage({ type: 'mono.remote.event', session: 'test-session', subscriptionId: queueSubscription,
    sequence: ++published, data: null });
}
function publishPlayback(currentPath, isPlaying) {
  port.postMessage({ type: 'mono.remote.event', session: 'test-session', subscriptionId: stateSubscription,
    sequence: ++published, data: { currentPath, isPlaying, position: 10, duration: 154, speed: 1 } });
}
function check(value, label) { if (!value) throw new Error(label); }
async function until(fn, label) {
  for (let i = 0; i < 150; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 15)); }
  throw new Error(label);
}
frame.onload = async () => {
  const channel = new MessageChannel(); port = channel.port1;
  port.onmessage = ({ data: request }) => {
    if (!request.requestId) return;
    const finish = () => {
      try { port.postMessage({ code: 1, message: '', data: data(request), requestId: request.requestId }); }
      catch (error) { document.body.dataset.result = error.message; }
    };
    const method = request.params?.method;
    if (method === 'open' || method === 'close') {
      artPeak = Math.max(artPeak, ++artPending);
      setTimeout(() => { artPending--; finish(); }, 12);
    } else finish();
  };
  frame.contentWindow.postMessage({ type: 'mono.host.connect', apiVersion: 2 }, '*', [channel.port2]);
  const q = selector => frame.contentDocument.querySelector(selector); const errors = []; frame.contentWindow.addEventListener("error", e => errors.push(e.message));
  try {
    await until(() => q('[aria-label="打开 Music Folder"]'), 'folder title missing');
    await until(() => [...frame.contentDocument.querySelectorAll('[aria-label="打开 Music Folder"] img')].some(img => img.naturalWidth), 'cover lease not displayed');
    const fold = q('#home-seam-fold');
    const beforeFold = q('#seam').clientWidth;
    check(fold.querySelectorAll('svg path').length === 8 && fold.querySelector('path').getAttribute('d')==='M2 12h6' && frame.contentWindow.getComputedStyle(fold).backgroundColor==='rgba(0, 0, 0, 0)', 'home fold icon did not match source');
    fold.click();
    await until(() => q('#seam').style.width==='0px' && q('#seam').style.visibility==='hidden' && !q('#seam-recenter').hidden, 'home rail was not folded');
    q('#seam-recenter').click();
    await until(() => q('#seam').clientWidth===beforeFold && !q('#seam[data-mono-seam-opening]'), 'home rail did not reopen');
    check([...frame.contentDocument.styleSheets].some(sheet => sheet.href?.endsWith('upstream/bravais.css')), 'Folia styles did not load');
    check(q('#seam').getBoundingClientRect().left > 300, 'center seam is misplaced');
    if (previewArtwork.length) { q('[data-page="albums"]').click(); await until(() => q('[aria-label="打开 Test Album"]'), "preview albums missing"); q('[aria-label="打开 Test Album"]').click(); await until(() => !q('#album-poster').hidden && q('#album-title').textContent, "preview poster missing"); return; }
    check(frame.contentDocument.querySelectorAll('.poster').length <= 320, 'too many mounted cards');
    const gear = q('#look');
    await until(() => calls.some(([method]) => method === 'settingsEntry'), 'Folia did not check for the native settings action');
    if (${nativeSettings}) await until(() => gear.title === 'Mono 设置' && calls.filter(([method]) => method === 'settingsEntry').at(-1)?.[1] === true, 'Mono settings gear was not registered');
    gear.click();
    if (${nativeSettings}) {
      await until(() => calls.some(([method]) => method === 'openSettings'), 'gear did not request native settings');
      check(!q('#settings').open, 'gear opened Bravais settings instead of Mono settings');
    } else {
      check(q('#settings').open && !calls.some(([method]) => method === 'openSettings'), 'legacy host lost the Bravais fallback');
      q('#close-settings').click();
    }
    check(['search-button','look'].every(id => q('#seam-content #' + id)), 'home dock moved search or settings away from the seam');
    check(q('#seam-content [data-bravais-seam-action="queue"]') && q('#seam-content [data-bravais-seam-action="more"]'),
      'home does not have the source toolbar layout');
    const field = q('#wall-scroll'), left = q('#wall-left');
    const win = frame.contentWindow;
    const worldScale = new win.DOMMatrixReadOnly(win.getComputedStyle(left).transform).a;
    check(field.clientWidth >= 1100 && Math.abs(worldScale - Math.min(.64, Math.max(.4,(field.clientHeight - 112)/816))) < .001,
      'wide desktop enlarged the cover wall beyond the Mono cap: ' + [field.clientWidth, worldScale]);
    const checkSeamEdges = () => {
      const seam = q('#seam').getBoundingClientRect(), mid = field.clientHeight * .53;
      const atMid = layer => [...q(layer).children].map(tile => tile.getBoundingClientRect()).filter(r => r.top < mid && r.bottom > mid);
      const leftEdge = Math.max(...atMid('#wall-left').map(rect => rect.right));
      const rightEdge = Math.min(...atMid('#wall-right').map(rect => rect.left));
      check(Math.abs(seam.left - leftEdge) <= 1 && Math.abs(rightEdge - seam.right) <= 1,
        'gap against seam: ' + [seam.left - leftEdge, rightEdge - seam.right]);
    };
    checkSeamEdges();
    const initial = left.style.transform, initialSeam = q('#seam').style.transform;
    const key = name => field.dispatchEvent(new frame.contentWindow.KeyboardEvent('keydown', { key: name, bubbles:true }));
    const search = q('#search-button');
    const gearOffset = gear.offsetLeft - search.offsetLeft;
    const gearStart = gear.getBoundingClientRect().left;
    for (let i = 0; i < 6; i++) {
      field.dispatchEvent(new win.WheelEvent('wheel', {deltaX: 24, deltaMode: 0, bubbles: true, cancelable: true}));
      await new Promise(r => win.requestAnimationFrame(r));
      const g = gear.getBoundingClientRect();
      check(gear.parentElement === search.parentElement && gear.offsetLeft - search.offsetLeft === gearOffset &&
        win.getComputedStyle(gear).visibility === 'visible' && !gear.inert &&
        gear.contains(frame.contentDocument.elementFromPoint(g.x + g.width/2, g.y + g.height/2)),
        'Folia gear disappeared or lost its toolbar position during pan');
    }
    check(Math.abs(gear.getBoundingClientRect().left - gearStart) > 1, 'gear did not move with the rail');
    key('ArrowRight'); checkSeamEdges();
    for (let i = 0; i < 26; i++) { key('ArrowRight'); if (i % 5 === 0) await new Promise(r => setTimeout(r, 25)); }
    check(left.style.transform !== initial && q('#seam').style.transform !== initialSeam, 'horizontal camera and seam did not move');
    const right = left.style.transform;
    for (let i = 0; i < 26; i++) key('ArrowDown');
    check(left.style.transform !== right && q('.poster'), 'vertical camera lost the repeating wall');
    for (let i = 0; i < 54; i++) { key('ArrowLeft'); key('ArrowUp'); }
    check(q('.poster') && frame.contentDocument.querySelectorAll('.poster').length <= 320, 'negative world positions or culling failed');
    await until(() => calls.some(([name]) => name === 'close'), 'artwork leases were not released');
    check(artPeak > 0 && artPeak <= 4, 'open and close requests exceeded the artwork budget');
    key('Home');
    q('[aria-label="打开 Music Folder"]').click();
    await until(() => q('[aria-label="展开 Test Song"]'), 'folder tracks not mounted');
    await until(() => !q('#seam[data-mono-seam-opening]'), 'folder rail did not settle');
    if (${nativeSettings}) await until(() => calls.filter(([method])=>method==='settingsEntry').at(-1)?.[1]===false, 'hidden Folia rail did not restore the host settings fallback');
    check(q('#seam-content').hidden && !q('#all-songs-panel').hidden, 'folder did not get the collection information rail');
    q('#folder-tree').click();
    check(q('#all-songs-list-entries').textContent.includes('Sub'), 'folder tree did not include the real child directory');
    q('#all-songs-list-close').click();
    const poster = [...frame.contentDocument.querySelectorAll('[aria-label="展开 Test Song"]')].find(tile => {
      const bounds = tile.getBoundingClientRect();
      return parseFloat(tile.style.width) < 816 && bounds.left >= 0 && bounds.right <= field.clientWidth
        && bounds.top >= 0 && bounds.bottom <= field.clientHeight;
    });
    check(poster, 'could not find a visible small cover to expand');
    const initialWidth = poster.style.width;
    const markers = '[data-bravais-reflowing]';
    poster.click();
    check(poster.classList.contains('is-expanded'), 'song does not reflow in place');
    if (${reduced}) {
      check(poster.style.width !== initialWidth && !q(markers), 'reduced motion did not skip reflow');
    } else {
      check(poster.style.width === initialWidth && poster.matches(markers), 'selected cover jumped before the first frame');
      const neighbor = q(markers + ':not(.is-expanded)');
      check(neighbor, 'neighbors did not join the reflow');
      const neighborBefore = neighbor.style.transform + neighbor.style.width + neighbor.style.height;
      await until(() => poster.matches(markers) && poster.style.width !== initialWidth &&
        neighbor.style.transform + neighbor.style.width + neighbor.style.height !== neighborBefore, 'no intermediate tile geometry').catch(error => { throw Error(error.message + ': ' + JSON.stringify([initialWidth,poster.style.width,poster.matches(markers),neighborBefore,neighbor.style.transform,neighbor.style.width,neighbor.style.height,neighbor.matches(markers)])); });
      const beforeSwitch = poster.style.width, beforeNeighbor = neighbor.style.width;
      neighbor.click();
      check(poster.style.width === beforeSwitch && neighbor.style.width === beforeNeighbor &&
        neighbor.classList.contains('is-expanded'), 'switching focus jumped to a target');
      key('Escape');
      check(!q('.is-expanded') && q(markers), 'Escape did not launch a collapse');
      await until(() => !q(markers), 'collapse did not settle');
      check(poster.style.width === initialWidth, 'collapse did not restore the starting width');
      poster.click();
      await until(() => !q(markers), 'expand did not settle');
      check(parseFloat(poster.style.width) > parseFloat(initialWidth), 'focused cover did not grow');
    }
    const focus = q('.poster.is-expanded');
    if (${nativeSettings}) {
      const star = focus.querySelector('[data-bravais-action="save-to-playlist"]');
      await until(() => !star.hidden, 'native playlist action missing');
      star.click();
      await until(() => calls.some(([name]) => name === 'openPlaylist'), 'star did not call the native dialog');
      check(!q('.bravais-song-playlists[open]'), 'Folia rendered a duplicate playlist dialog');
    }
    await until(() => parseFloat(focus.style.width) > 800, 'Bravais expanded card did not settle');
    const bravaisPixels = parseFloat(focus.style.width) * worldScale;
    check(bravaisPixels <= 523, 'expanded cover exceeds the accepted desktop size');
    check(focus.querySelector('[data-bravais-action="open-artist"]').textContent === 'Test Artist' &&
      focus.querySelector('[data-bravais-action="open-album"]').textContent === 'Test Album' &&
      focus.querySelector('.bravais-focus-links').textContent.includes('2:34'), 'focused metadata links or duration missing');
    await until(() => !focus.querySelector('[data-bravais-action="enqueue"]').hidden, 'queue capability not shown');
    focus.querySelector('[data-bravais-action="enqueue"]').click();
    await until(() => focus.querySelector('[data-bravais-action="enqueue"]').textContent.includes('已在队列'), 'queue status did not update after append');
    check(!calls.some(([name]) => ['playTrackById','playQueueIndex','startQueue'].includes(name)), 'single click started playback');
    const more = focus.querySelector('[data-bravais-action="more"]');
    const menu = focus.querySelector('.bravais-focus-menu');
    const favorite = menu.querySelector('[data-bravais-action="favorite"]');
    const nextUp = menu.querySelector('[data-bravais-action="queue-next"]');
    check(!more.hidden && menu.hidden && !focus.querySelector('[data-bravais-action="collapse"]'), 'Bravais corners did not match intended controls');
    check(focus.querySelector('.bravais-tile-quick').childElementCount === 1 && !nextUp.hidden,
      'native actions should be in More, not in the quick corner');
    more.click();
    check(!menu.hidden && more.getAttribute('aria-expanded') === 'true', 'More did not open');
    favorite.click();
    await until(() => favorite.getAttribute('aria-pressed') === 'true', 'More favorite did not call the native service');
    more.click();
    nextUp.click();
    await until(() => calls.some(([name, args]) => name === 'insertNext' && args.track.id === 91), 'More next-up did not call the native service');
    more.click();
    more.dispatchEvent(new win.KeyboardEvent('keydown', {key:'Escape',bubbles:true}));
    check(menu.hidden && focus.classList.contains('is-expanded'), 'Escape must close More before collapsing the cover');
    check(calls.some(([name, params]) => name === 'listFolderTracks' && params.path === 'D:/music'), 'wrong folder request');
    q('[aria-label="播放 Test Song"]').click();
    await until(() => calls.some(([name, params]) => name === 'playQueueIndex' && params.index === 0), 'existing matching queue should play by index');
    await until(() => stateSubscription, 'no playback subscription');
    publishPlayback('d:\\\\MUSIC\\\\SUB\\\\test.flac', true);
    await until(() => q('[aria-label="暂停 Test Song"]'), 'playing track card did not follow host state');
    const capsule = q('#transport'), capsuleWidth = () => capsule.getBoundingClientRect().width;
    const initialCapsule = capsuleWidth();
    const pointer = kind => capsule.dispatchEvent(new frame.contentWindow.PointerEvent(kind, { pointerType:'mouse' }));
    pointer('pointerenter');
    await until(() => capsuleWidth() > initialCapsule + 100 &&
      q('#transport .folia-capsule-slots [data-capsule-action="player"]')?.getBoundingClientRect().width > 0, 'player capsule did not expand');
    await until(() => q('#transport [data-capsule-action="settings"]')?.getBoundingClientRect().width > 0, 'quick tools did not appear after dwell');
    const queueTool = q('#transport .folia-capsule-toolbar [data-capsule-action="queue"]');
    check(queueTool, 'queue belongs in the quick bar');
    queueTool.click();
    await until(() => q('#transport-queue-panel').open, 'the playback bar must retain the normal queue');
    check(q('#mono-lattice').hidden, 'the playback bar queue unexpectedly opened Lattice');
    q('#transport-queue-panel header button').click();
    pointer('pointerleave');
    await until(() => Math.abs(capsuleWidth() - initialCapsule) < 2, 'player capsule did not collapse again');
    await until(() => !focus.querySelector('[data-bravais-action="enter"]').hidden, 'playback-view arrow missing');
    const isPlaybackMutation = ([name]) => ['playTrackById','playQueueIndex','startQueue','pause','resume','seek'].includes(name);
    const beforeBravaisLyrics = calls.filter(isPlaybackMutation).length;
    const bravaisLyrics = focus.querySelector('[data-bravais-action="enter"]');
    check(bravaisLyrics.getAttribute('aria-label') === '打开 Mono 歌词页', 'Bravais arrow has the wrong hint');
    bravaisLyrics.click();
    await until(() => calls.some(([name]) => name === 'openPlayback'), 'Bravais arrow did not open native lyrics');
    check(calls.filter(isPlaybackMutation).length === beforeBravaisLyrics, 'Bravais lyrics arrow touched playback or queue');
    q('[aria-label="暂停 Test Song"]').click();
    await until(() => calls.some(([name]) => name === 'pause'), 'did not pause current track');
    publishPlayback(track.path, false);
    await until(() => q('[aria-label="继续播放 Test Song"]'), 'paused track did not show continue');
    q('[aria-label="继续播放 Test Song"]').click();
    await until(() => calls.some(([name]) => name === 'resume'), 'did not resume current track');
    check(calls.filter(([name]) => ['playTrackById','playQueueIndex','startQueue'].includes(name)).length === 1, 'pause/resume restarted track');
    publishPlayback('D:/music/another.flac', true);
    await until(() => q('[aria-label="播放 Test Song"]'), 'other song did not clear current card state');
    const nearBottom = [...frame.contentDocument.querySelectorAll('.poster')].filter(tile => {
      const bounds = tile.getBoundingClientRect();
      return bounds.top > field.clientHeight * .46 && bounds.top < field.clientHeight - 12 &&
        bounds.left > 0 && bounds.right < field.clientWidth && !tile.classList.contains('is-expanded');
    }).sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top).at(0);
    check(nearBottom, 'fixture has no lower tile to reveal');
    nearBottom.click();
    await until(() => nearBottom.classList.contains('is-expanded') && !q('[data-bravais-reflowing]'), 'lower cover did not settle');
    await until(() => nearBottom.getBoundingClientRect().bottom <= q('#transport').getBoundingClientRect().top + 2,
      'revealed cover still overlaps the transport').catch(error => { throw Error(error.message + ': ' +
        JSON.stringify([nearBottom.getBoundingClientRect(), q('#transport').getBoundingClientRect().top, field.clientHeight])); });
    q('#search-button').click();
    q('#filter').value = 'Test Song'; q('#filter').dispatchEvent(new Event('input'));
    check(frame.contentDocument.querySelectorAll('.poster').length === 1, 'filtered song repeated across the wall');
    for (let i = 0; i < 8; i++) { key('ArrowDown'); key('ArrowRight'); }
    check(frame.contentDocument.querySelectorAll('.poster').length === 1, 'finite wall escaped its camera range');
    q('#filter').value = 'no matching song'; q('#filter').dispatchEvent(new Event('input'));
    await until(() => !q('.poster'), 'filter leaves old posters');
    q('#back').click(); await until(() => q('[aria-label="打开 Music Folder"]'), 'home return failed');
    async function switchHomeTab(kind, cardLabel) {
      await until(() => !q('[data-bravais-seam-flip]') && !q('#seam[data-mono-seam-opening]'), 'previous rail did not settle');
      const rail=q('#seam'), width=rail.clientWidth, position=rail.style.transform;
      const count=() => calls.filter(([method])=>method==='statistics').length;
      const before=count();
      q('#routes [data-page="'+kind+'"]').click();
      const reduced=${reduced};
      const timing=(duration,easing)=>[...frame.contentDocument.querySelectorAll('.poster')].some(tile=>tile.getAnimations().some(a=>{const t=a.effect.getTiming(); return t.duration===duration && t.easing.replace(/ /g,'')===easing;}));
      check(timing(reduced?90:280,reduced?'ease-in':'cubic-bezier(0.4,0,1,1)'), 'home tab wall exit did not use Folia timing');
      check(!q('[data-bravais-seam-flip]') && !rail.hasAttribute('data-mono-seam-opening'), 'home rail started animating during a tab change');
      await until(() => q('[aria-label="打开 '+cardLabel+'"]') && timing(reduced?90:420,reduced?'ease-out':'cubic-bezier(0.2,0.9,0.3,1.04)'), 'home tab wall entrance or Folia timing missing');
      check(!q('[data-bravais-seam-flip]') && !rail.hasAttribute('data-mono-seam-opening') && rail.clientWidth===width && rail.style.transform===position, 'home rail moved during the tab change');
      check(q('#title').textContent==='本地' && q('#routes [data-page="'+kind+'"]').getAttribute('aria-current')==='true', 'home tab selection changed the local scope');
      check(count()===before, 'home tab reloaded library statistics between the two waves');
    }
    await switchHomeTab('albums','Test Album');
    const alias = '[aria-label="打开 Test Album"]';
    await until(() => [...frame.contentDocument.querySelectorAll(alias)].some(tile => tile.querySelector('img')?.naturalWidth &&
      !tile.getAnimations().length), 'album art did not load');
    const albumTile = [...frame.contentDocument.querySelectorAll(alias)].find(tile => tile.querySelector('img')?.naturalWidth && !tile.getAnimations().length);
    albumTile.click();
    await until(() => q('[aria-label="展开 Test Song"]'), 'album tracks not mounted');
    check(q('[data-album-art="mosaic"]'), 'shared album art is not tiled as a mosaic');
    if (!${reduced}) {
      await until(() => q('[data-bravais-cover-flight="forward"]'), 'cover did not fly into the album poster');
      await until(() => !q('[data-bravais-cover-flight="forward"]'), 'album cover flight did not finish');
    }
    check(!q('#album-poster').hidden && q('#album-title').textContent === 'Test Album', 'album poster not rendered');
    check(q('#album-play').getBoundingClientRect().bottom < frame.contentWindow.innerHeight, 'tilted album actions fell below viewport');
    q('#album-play').click(); await until(() => calls.some(([name, args]) => name === 'startQueue' && args.tracks[0].id === 91), 'album play all not sent');
    q('#album-enqueue').click(); await until(() => calls.some(([name, args]) => name === 'append' && args.track.id === 91), 'album enqueue not sent');
    q('#next').click(); await until(() => calls.some(([name]) => name === 'next'), 'queue transport not called');
    check(calls.some(([name, params]) => name === 'listAlbumTracks' && params.name === 'Test Album'), 'wrong album request');
    check(q('#position').textContent.startsWith('0:'), 'playback position not reflected');
    q('#album-back').click();
    await until(() => q('[aria-label="打开 Test Album"]'), 'could not return to the album wall');
    if (!${reduced}) await until(() => q('[data-bravais-cover-flight="back"]'), 'cover did not fly back to the originating slot');
    q('#floating-look').click(); check(q('#settings').open, 'look panel not opened');
    q('#light').value = 'clear'; q('#light').dispatchEvent(new Event('change'));
    check(q('#scene').dataset.light === 'clear', 'transmission setting not applied');
    q('#close-settings').click();
    await until(() => !q('#seam[data-mono-seam-opening]'), 'previous rail did not settle');
    const narrowWidth=q('#seam').clientWidth, startWall=left.style.transform;
    q('[data-page="all"]').click();
    check(q('[data-bravais-seam-flip="' + (${reduced} ? 'fade-out' : 'flip-out') + '"]'), 'old rail did not animate out');
    if (!${reduced}) await until(() => q('#seam[data-mono-seam-opening]') && q('#seam').clientWidth > narrowWidth+3 && q('#seam').clientWidth < 295 && left.style.transform!==startWall, 'opening never showed an intermediate width while moving the wall');
    await until(() => !q('#seam[data-mono-seam-opening]') && !q('#all-songs-panel').hidden && q('#all-songs-total').textContent.trim() === '1 首', 'all-songs collection not mounted');
    check(q('#seam-content').hidden && q('#seam').clientWidth >= 260, 'all-songs reused the narrow homepage rail');
    check(q('#all-songs-panel .bravais-seam-vtitle').textContent === '全部歌曲', 'missing collection title');
    const rail = q('#seam'), matrix = new win.DOMMatrixReadOnly(win.getComputedStyle(rail).transform);
    check(Math.abs(matrix.b) > .01, 'collection seam is not tilted');
    const railCenter = matrix.transformPoint({ x: rail.clientWidth / 2, y: 0 });
    for (const y of [1, field.clientHeight - 2]) {
      const x = railCenter.x + matrix.c * (y - railCenter.y) / matrix.d;
      const hits = frame.contentDocument.elementsFromPoint(x,y);
      check(x > 0 && x < field.clientWidth && hits.some(hit => rail.contains(hit)), 'tilted seam exposes the stage at ' + [x,y]);
    }
    check(q('#all-songs-panel').offsetHeight === field.clientHeight, 'bleed changed the information panel height');
    q('#all-songs-list').click();
    check(!q('#all-songs-list-panel').hidden && q('#seam').contains(q('#all-songs-list-panel')) && q('#all-songs-list-entries').textContent.includes('Test Song'), 'collection list missing song');
    q('#all-songs-list-close').click();
    q('#all-songs-filter').value = 'Test Song';
    q('#all-songs-filter').dispatchEvent(new Event('input'));
    await until(() => frame.contentDocument.querySelectorAll('.poster').length === 1, 'inline filter was not connected to the wall');
    q('#all-songs-fold').click();
    if (!${reduced}) await until(() => q('#seam[data-mono-seam-opening]') && q('#seam').clientWidth > 70 && q('#seam').clientWidth < 290, 'rail snapped when folding');
    await until(() => !q('#seam[data-mono-seam-opening]') && !q('#all-songs-spine').hidden && q('#seam').clientWidth <= 75, 'collection did not fold to a spine');
    q('#all-songs-expand').click();
    await until(() => !q('#seam[data-mono-seam-opening]') && !q('#all-songs-panel').hidden && q('#seam').clientWidth >= 260, 'collection did not reopen its full panel');
    q('#all-songs-play').click();
    await until(() => calls.filter(([name]) => name === 'startQueue').length === 2, 'collection play all was not sent');
    q('#all-songs-shuffle').click();
    await until(() => calls.some(([name, args]) => name === 'startQueue' && args.playbackMode === 'shuffle'), 'shuffle was not sent');
    // Reproduce the reported case: current list differs from the older native queue.
    queued.clear();
    queued.set(staleTrack.path, staleTrack);
    const readCount = calls.filter(([name]) => name === 'readQueue').length;
    publishQueue();
    publishPlayback(staleTrack.path, true);
    await until(() => calls.filter(([name]) => name === 'readQueue').length > readCount, 'old host queue invalidation not read');
    q('[aria-label="展开 Test Song"]').click();
    await until(() => q('[aria-label="播放 Test Song"]'), 'selected collection song never showed Play');
    q('[aria-label="播放 Test Song"]').click();
    await until(() => calls.filter(([name]) => name === 'startQueue').length === 4 &&
      q('[aria-label="暂停 Test Song"]'), 'selected song did not start through the collection queue');
    const [, selectedPlay] = calls.filter(([name]) => name === 'startQueue').at(-1);
    check(selectedPlay.requestedSource === track.path && selectedPlay.tracks.map(track => track.id).join() === '91' &&
      selectedPlay.playbackMode === 'shuffle' && !queued.has(staleTrack.path) && queued.has(track.path),
      'single-song playback did not replace old native queue while retaining playback mode');
    q('#all-songs-back').click();
    await until(() => q('#all-songs-panel').hidden && !q('#seam-content').hidden, 'collection back did not restore the normal rail');
    const latticeTool = q('[data-bravais-seam-action="queue"]');
    publishPlayback(null, false);
    latticeTool.click();
    await until(() => q('#mono-lattice').dataset.wallHandoffPhase === (${reduced} ? 'fading' : 'flipping'), 'missing original-style opening handoff');
    await until(() => !q('#mono-lattice').hasAttribute('data-wall-handoff') && q('#mono-lattice .lattice-poster'), 'home dock did not open the populated Lattice wall');
    check(!q('#transport-queue-panel').open && q('#mono-lattice .lattice-poster strong').textContent === 'Test Song' &&
      ![...frame.contentDocument.querySelectorAll('#mono-lattice .lattice-poster strong')].some(title => title.textContent === staleTrack.title),
      'Lattice did not display the updated native queue or retained the old playlist');
    check(q('#mono-lattice #transport') === capsule && win.getComputedStyle(capsule).visibility === 'hidden',
      'Lattice must use on-card playback instead of the Bravais capsule');
    const wallCover = [...frame.contentDocument.querySelectorAll('#mono-lattice .lattice-poster')].find(tile => {
      const r = tile.getBoundingClientRect();
      return r.x >= 0 && r.y >= 45 && r.right <= field.clientWidth && r.bottom <= field.clientHeight;
    });
    check(wallCover, 'no Lattice cover visible onscreen');
    const idleWorld = q('#mono-lattice .lattice-world');
    const idleScale = new win.DOMMatrixReadOnly(win.getComputedStyle(idleWorld).transform).a;
    check(Math.abs(idleScale - worldScale) < .001, 'Lattice used a different viewport scale');
    const unit = bravaisPixels / 6;
    const idleCovers = [...idleWorld.querySelectorAll('.lattice-poster:not(.is-expanded)')];
    check(idleCovers.length > 2, 'not enough ordinary queue covers to measure');
    const idleRects = idleCovers.map(cover => {
      const m = new win.DOMMatrixReadOnly(cover.style.transform);
      return { x:m.e, y:m.f, w:parseFloat(cover.style.width), h:parseFloat(cover.style.height) };
    });
    for (const {w,h} of idleRects) {
      for (const pixels of [w * idleScale,h * idleScale]) {
        const span = Math.round(pixels / unit);
        check(span >= 1 && Math.abs(pixels - span * unit) < .1, 'ordinary Lattice cover does not fill the Bravais grid: '+[pixels,unit]);
      }
    }
    check(idleRects.some(a => idleRects.some(b => a.x + a.w === b.x && Math.max(a.y,b.y) < Math.min(a.y+a.h,b.y+b.h))),
      'ordinary Lattice covers still have a physical gap');
    wallCover.click();
    await until(() => wallCover.classList.contains('is-expanded'), 'Lattice cover could not expand');
    const latticeWorld = q('#mono-lattice .lattice-world');
    const latticeScale = new win.DOMMatrixReadOnly(win.getComputedStyle(latticeWorld).transform).a;
    const latticePixels = parseFloat(wallCover.style.width) * latticeScale;
    check(Math.abs(latticePixels - bravaisPixels) <= 2 && latticePixels <= 523,
      'Lattice expanded cover differs from Bravais: ' + [latticePixels, bravaisPixels]);
    const indexedPlays = calls.filter(([name]) => name === 'playQueueIndex').length;
    wallCover.querySelector('.mono-lattice-play').click();
    await until(() => calls.filter(([name, params]) => name === 'playQueueIndex' && params.index === 0).length > indexedPlays, 'Lattice did not play by native queue index');
    publishPlayback(track.path, true);
    await until(() => {
      const playing = q('#mono-lattice .lattice-poster.is-expanded.is-current');
      return playing?.classList.contains('has-live-lyrics') && playing.querySelector('.mono-lattice-lyrics strong')?.textContent === 'Playing lyric' &&
        playing.querySelector('.mono-lattice-play').title === '暂停';
    }, 'Lattice did not focus the playing song with timed lyrics and inline transport');
    const beforeLatticeLyrics = calls.filter(isPlaybackMutation).length;
    const openCount = calls.filter(([name]) => name === 'openPlayback').length;
    const latticeLyrics = q('#mono-lattice .is-expanded.is-current .mono-lattice-open-player');
    check(!latticeLyrics.hidden && latticeLyrics.title === bravaisLyrics.title, 'Lattice arrow did not use the common lyrics hint');
    latticeLyrics.click();
    await until(() => calls.filter(([name]) => name === 'openPlayback').length > openCount, 'Lattice arrow did not open native lyrics');
    check(calls.filter(isPlaybackMutation).length === beforeLatticeLyrics, 'Lattice lyrics arrow touched playback or queue');
    const scrub = q('#mono-lattice .is-expanded.is-current input');
    check(!scrub.disabled, 'current song must allow seeking');
    scrub.value = '25'; scrub.dispatchEvent(new win.Event('change'));
    await until(() => calls.some(([name,args])=>name==='seek' && args.seconds === 25), 'inline progress did not seek through Mono');
    const motion = !win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const latticeLocate = q('#mono-lattice .mono-lattice-locate');
    const movingField = q('#mono-lattice .lattice-field');
    const centered = () => {
      const r = q('#mono-lattice .is-expanded.is-current')?.getBoundingClientRect(), b = movingField.getBoundingClientRect();
      return r && Math.abs((r.left+r.right-b.left-b.right)/2) < 2 && Math.abs((r.top+r.bottom-b.top-b.bottom)/2) < 2;
    };
    check(latticeLocate.dataset.gridLocate === 'here' && latticeLocate.querySelector('circle').getAttribute('r') === '8', 'Lattice original crosshair missing');
    const oldPan = latticeWorld.style.transform;
    movingField.dispatchEvent(new win.WheelEvent('wheel', {deltaX:180, deltaY:105, cancelable:true}));
    await until(() => latticeWorld.style.transform !== oldPan && !centered(), 'test could not pan away from playing cover');
    const away = latticeWorld.style.transform;
    latticeLocate.click();
    if (motion) {
      check(latticeWorld.style.transform === away && latticeLocate.querySelector('.locate-ring'), 'Lattice locate skipped pan or Folia ring');
      await until(() => latticeWorld.style.transform !== away && !centered(), 'Lattice locate did not pass through an intermediate frame');
    } else check(!latticeLocate.querySelector('.locate-ring'), 'reduced motion drew a full pulse');
    await until(centered, 'Lattice locator did not center the playing card');
    q('#mono-lattice .lattice-back[aria-label="返回 Bravais"]').click();
    await until(() => q('#mono-lattice').dataset.wallHandoff === 'from-lattice', 'return handoff did not start');
    await until(() => q('#mono-lattice').hidden && q('#scene #transport') === capsule, 'Lattice back did not return to Bravais');
    await switchHomeTab('artists','Test Artist');
    await switchHomeTab('home','Music Folder');
    await switchHomeTab('artists','Test Artist');
    q('[aria-label="打开 Test Artist"]').click();
    await until(() => !q('#artist-poster').hidden && q('.bravais-poster-song')?.textContent.includes('Test Song') && q('[aria-label="打开 Test Album"]'), 'artist poster or mixed album wall missing');
    const bravaisLocate = q('#bravais-locate');
    check(!bravaisLocate.hidden && bravaisLocate.dataset.gridLocate === 'here' &&
      bravaisLocate.querySelector('svg').innerHTML === latticeLocate.querySelector('svg').innerHTML, 'Bravais did not expose the common Folia locate control');
    bravaisLocate.click();
    if (motion) check(bravaisLocate.querySelector('.locate-mark'), 'Bravais locate mark did not animate');
    await until(() => q('#wall-scroll .poster.is-expanded.is-current'), 'Bravais locator did not reveal the playing card');
    q('#artist-poster .bravais-poster-filter').click();
    await until(() => q('#artist-poster').hidden && !q('#all-songs-panel').hidden, 'artist filter did not open the seam instead of a floating finder');
    q('#all-songs-filter').value = 'no matching album';
    q('#all-songs-filter').dispatchEvent(new Event('input'));
    await until(() => q('[aria-label="展开 Test Song"]') && !q('[aria-label="打开 Test Album"]'), 'artist filter must keep local songs and filter albums');
    q('#poster-filter-close').click();
    await until(() => !q('#artist-poster').hidden && q('[aria-label="打开 Test Album"]'), 'artist filter did not return to the poster');
    document.body.dataset.result = 'pass';
  } catch (error) { document.body.dataset.result = error.message + " | " + q("#status")?.textContent + " | " + JSON.stringify([calls.slice(-15), errors, frame.contentDocument.querySelectorAll(".poster").length, q("#wall-scroll").clientWidth, q("#count").textContent]); }
  finally { if (!previewArtwork.length) void fetch('/result', { method: 'POST', body: document.body.dataset.result || 'No result' }); }
};
frame.src = '/ui/index.html';
</script>`;
const assets = new Map([['/', ['text/html', Buffer.from(template)]],
  ...await Promise.all([['index.html','text/html'],['main.js','text/javascript'],['style.css','text/css'],['album-wall.css','text/css'],['song-actions.css','text/css'],['folia-home.css','text/css'],['folia-transport.css','text/css'],['lattice-player.css','text/css'],
    ...['wall.css','bravais.css','bravaisCollection.css','bravaisHome.css','bravaisSeamLooks.css','bravaisTileKinds.css','bravaisPoster.css','bravaisAlbumPoster.css'].map(file => ['upstream/' + file, 'text/css'])].map(async ([file, mime]) =>
    ['/ui/' + file, [mime, await readFile(path.join(root, 'dist/ui', file))]]))]);
let report;
const result = new Promise(resolve => { report = resolve; });
const server = createServer((req,res) => {
  if (req.url === '/result' && req.method === 'POST') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => { res.writeHead(204).end(); report(body); });
    return;
  }
  const asset = assets.get(req.url);
  if (!asset) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': asset[0], 'cache-control': 'no-store' }); res.end(asset[1]);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  const proc = spawn(browser, ['--headless', '--disable-gpu', '--disable-background-networking', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--no-first-run',
    '--user-data-dir=' + process.env.MONO_TEST_BROWSER_PROFILE, '--window-size=1280,900',
    ...(screenshot || reduced ? ['--force-prefers-reduced-motion'] : []),
    ...(screenshot ? ['--virtual-time-budget=7000', '--run-all-compositor-stages-before-draw', '--screenshot=' + screenshot] : []),
    'http://127.0.0.1:' + server.address().port], { windowsHide: true });
  let stderr = '';
  proc.stderr.on('data', bytes => { stderr += bytes; });
  const exited = new Promise((resolve, reject) => {
    proc.on('exit', code => screenshot && code === 0 ? resolve('pass') : reject(Error('Chrome exited: ' + code + ' ' + stderr)));
    proc.on('error', reject);
  });
  let timer;
  try {
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Browser verification timed out: ' + stderr)), 25000); });
    const received = await Promise.race([result, exited, timeout]);
    assert.equal(received, 'pass', 'Bravais mounted-page checks');
    console.log('PASS: Chrome / Mono API fixture: wall, click reflow, playback, albums, search and artwork budget' +
      (reduced ? ' (reduced motion)' : ''));
  } finally {
    clearTimeout(timer);
    if (!proc.killed && proc.exitCode === null) proc.kill();
  }
} finally { server.close(); }
