import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';

const root = path.dirname(fileURLToPath(import.meta.url));
const browser = process.env.MONO_TEST_BROWSER;
if (!browser || !process.env.MONO_TEST_BROWSER_PROFILE) throw new Error('Set MONO_TEST_BROWSER and a fresh MONO_TEST_BROWSER_PROFILE');
const manifest = JSON.parse(await readFile(path.join(root, 'dist/manifest.json'), 'utf8'));
const declaredServices = manifest.modules[0].requires.map(item => item.serviceId);
const screenshot = process.env.MONO_PREVIEW_SCREENSHOT;
const nativeSettings = !process.env.MONO_TEST_LEGACY_SETTINGS;
const reduced = Boolean(process.env.MONO_TEST_REDUCED_MOTION);
const coverFile = process.env.MONO_PREVIEW_COVER;
const dragonPreview = Boolean(screenshot && process.env.MONO_PREVIEW_PAGE === 'dragon-artist');
const artistPreview = dragonPreview || Boolean(screenshot && process.env.MONO_PREVIEW_PAGE === 'artist');
const alternateCover = process.env.MONO_PREVIEW_OTHER_COVER;
const eggPreview = Boolean(screenshot && process.env.MONO_PREVIEW_PAGE === 'egg-album');
const previewColors = process.env.MONO_PREVIEW_COLORS?.split(',') ?? ['#548cc1', '#243553', '#d1d8df'];
const previewCover = screenshot && coverFile ? 'data:image/png;base64,' + (await readFile(coverFile)).toString('base64') : null;
const previewArtwork = previewCover ? [previewCover, alternateCover ? 'data:image/png;base64,' + (await readFile(alternateCover)).toString('base64') : previewCover] : screenshot ? await Promise.all(['cover.jpg','cover-2.jpg'].map(async file =>
  'data:image/jpeg;base64,' + (await readFile(path.join(root, '../folia/ui', file))).toString('base64'))) : [];
const template = `<!doctype html><meta charset="UTF-8"><body style="margin:0;background:#1a1517"><iframe style="display:block;border:0;width:100vw;height:100vh" sandbox="allow-scripts allow-same-origin"></iframe>
<script>
const frame = document.querySelector('iframe'), calls = [];
let port, published = 0, stateSubscription, queueSubscription, artPending = 0, artPeak = 0;
const libraryId = 'mono.library-host-service', playerId = 'mono.playback-host-service', artId = 'mono.artwork-host-service';
const queued = new Map(), attemptsByArtwork = new Map();
let queueMode = 'repeat';
let wallConfig = { valid: true, packageRevision: 'fixture', revision: 0, value: { wallLighting: 'on', wallLight: 'solid', seamClear: false, collectionEdges: true, collectionTilt: true } };
let liked = [], playlistSubscription, playlistTitle = 'Fixture Playlists';
const queueId = 'mono.playback-queue-host-service';
const lyricsId = 'mono.local-lyrics-host-service';
const notificationId = 'mono.notifications';
const managerId = 'mono.plugin-manager.web.service';
let failFoliaPlay = false, holdQueueReplacement = false, pendingQueueReplacement, rejectStartQueue = false, capturedStartQueue;
const favoriteId = 'mono.favorite-host-service';
const playlistId = 'mono.playlist-host-service';
const audioId = 'mono.audio-output-host-service';
const sourceSearchId = 'mono.music-source-host-service', historyServiceId = 'mono.search-history-host-service';
let searchHistory = ['Saved keyword'];
let outputLevel=.72, outputMuted=false;
const methods = { [sourceSearchId]: ['listSources','search'], [historyServiceId]: ['updateSearchHistory'], [audioId]: ['getState','setVolume','setMuted'], [managerId]: ['open'], [playlistId]: ['playlists','createPlaylist','editPlaylistTracks'], [notificationId]: ['showNotification'], [favoriteId]: ['favorites','addFavorite','removeFavorite'], [lyricsId]: ['resolve','parseLyrics'], [queueId]: ['readQueue','startQueue','replaceQueue','append','insertNext','previous','next','playQueueIndex','setPlaybackMode'], [libraryId]: ['directories', 'statistics', 'listFolderTracks', 'listAlbumTracks', 'listArtistTracks', 'list', 'recent', 'latest', ...(${nativeSettings} ? ['pickAndScan','removeFolders'] : [])],
  [playerId]: ['readState', 'readCurrent', 'play', 'playTrackById', 'seek', 'pause', 'resume'], [artId]: ['open', 'close', 'palette'] };
const serviceIds = Object.keys(methods), declared = ${JSON.stringify(declaredServices)};
let savedSession = true, savedPosition = 132;
let denseWall = false;
const albumName = ${JSON.stringify(dragonPreview ? '我爱你你却爱着他' : artistPreview ? '海市蜃楼' : eggPreview ? '蛋仔星派对' : previewCover ? '白狐（温柔版）' : 'Test Album')};
const artistName = ${JSON.stringify(dragonPreview ? '黑龙' : artistPreview ? '三叔说' : 'Test Artist')};
const artistPreview = ${JSON.stringify(artistPreview)};
const dragonPreview = ${JSON.stringify(dragonPreview)};
const track = { id: 91, path: 'D:/music/Sub/test.flac', album: albumName, title: artistPreview ? albumName : 'Test Song', artist: [artistName], artwork: 'cache:art', duration: 154 };
const staleTrack = { id: 189, path: 'D:/music/old.flac', title: 'Old Playlist Song' };
const thumb = 'http://mono-image.localhost/cover-thumbnails/test.jpg';
const wrappedCover = 'http://mono-image.localhost/track-original/91?thumbnail=' + encodeURIComponent(thumb);
const cover = { id: 91, artwork: wrappedCover };
track.artwork = wrappedCover;
const dragonTrack = {...track, id:92,path:'D:/music/Sub/dragon.flac', title:'38度6', album:'38度6', artwork:'cache:other'};
const otherCover = { id: 92, artwork: 'cache:other' };
const previewArtwork = ${JSON.stringify(previewArtwork)};
const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="orange"/></svg>');
function data(request) {
  if (request.method === 'services.resolve') {
    const serviceId = request.params.serviceId, index = serviceIds.indexOf(serviceId);
    if (serviceId === managerId && !${nativeSettings}) throw { code: 'SERVICE_UNAVAILABLE' };
    if (!declared.includes(serviceId)) throw new Error('Undeclared service dependency: ' + serviceId);
    return { serviceId, handle: '00000000-0000-4000-8000-' + String(index).padStart(12, '0'),
      methods: Object.fromEntries(methods[serviceId].map(name => [name, {}])),
      events: { changed: {}, recentChanged: {}, state: {}, queue: {}, playlistsChanged: {}, favoritesChanged: {} } };
  }
  if (request.method === 'services.events.subscribe') {
    if (request.params.topic === 'state') stateSubscription = request.params.subscriptionId;
    if (request.params.topic === 'queue') queueSubscription = request.params.subscriptionId;
    if (request.params.topic === 'playlistsChanged') playlistSubscription = request.params.subscriptionId;
    return { subscriptionId: request.params.subscriptionId, requiresAck: false };
  }
  if (request.method === 'services.events.unsubscribe' && request.params.subscriptionId === playlistSubscription) {
    playlistSubscription = null; calls.push(['playlistUnsubscribe']);
  }
  if (request.method === 'config.get' || (request.method === 'events.subscribe' && request.params.topic === 'config.changed')) return wallConfig;
  if (request.method === 'config.set') {
    check(request.params.packageRevision === wallConfig.packageRevision && request.params.revision === wallConfig.revision, 'wall config write lost the revision');
    wallConfig = { ...wallConfig, revision: wallConfig.revision + 1, value: request.params.value };
    return wallConfig;
  }
  if (request.method === 'page.playback.background.close') {
    check(Object.keys(request.params).length===0,'closing the backdrop should only clear this instance');
    calls.push(['homeBackdrop',{visible:false,blur:false,lyrics:false}]); return null;
  }
  if (request.method === 'page.playback.open' && request.params.showLyrics===false) {
    const {blur,wallLyrics}=request.params;
    check(typeof blur==='boolean' && typeof wallLyrics==='boolean','background-only open must use flags');
    calls.push(['homeBackdrop',{visible:true,blur,lyrics:wallLyrics}]); return null;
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
  if (request.method.startsWith('page.playlist.')) throw Error('Folia must use the backend playlist service');
  if (request.method.startsWith('page.library.importFolder')) throw Error('Folia called the retired scan bridge');
  if (request.method === 'page.playback.transition.register') {
    for (const direction of ['open','close']) {
      check(request.params[direction]?.kind === 'home-fade' && request.params[direction].durationMs === 250, 'Folia should register its 250ms home fade for '+direction);
    }
    return null;
  }
  if (request.method === 'page.playback.available') return true;
  if (request.method === 'page.playback.open') {
    check(Object.keys(request.params).join(',') === 'moveBackground' && request.params.moveBackground === false, 'Folia native lyrics must explicitly keep the background fixed without selecting or seeking a song');
    calls.push(['openPlayback']); return null;
  }
  if (request.method !== 'services.call') return null;
  const { method, params } = request.params;
  calls.push([method, params]);
  if (method === 'listSources' || method === 'search') {
    check(request.params.handle.endsWith(String(serviceIds.indexOf(sourceSearchId)).padStart(12,'0')) &&
      params.capability === 'music', 'online search bypassed the Mono source broker');
    if (method === 'listSources') return [{id:'fixture-online',name:'Fixture Source',enabled:true},
      {id:'fixture-second',name:'Second Source',enabled:true},{id:'fixture-disabled',name:'Disabled',enabled:false}];
    check(params.keyword === 'demo search' && params.limit === 30, 'invalid online search input');
    return JSON.stringify({tracks:[{id:params.cursor ? 'next' : 'first', title:params.cursor ? 'Online next' : 'Online result',
      artist:['Online Artist'], providerId:params.sourceId, duration:180,sourceRaw:{opaque:true}}],
      nextCursor:params.cursor ? null : 'fixture-cursor'});
  }
  if (method === 'updateSearchHistory') {
    check(request.params.handle.endsWith(String(serviceIds.indexOf(historyServiceId)).padStart(12,'0')), 'history bypassed Mono history');
    if (params.action === 'record') searchHistory = [params.keyword,...searchHistory.filter(item=>item!==params.keyword)];
    if (params.action === 'remove') searchHistory = searchHistory.filter(item=>item!==params.keyword);
    return searchHistory;
  }
  if (method === 'removeFolders') {
    check(request.params.handle.endsWith(String(serviceIds.indexOf(libraryId)).padStart(12, '0')) &&
      Object.keys(params).join(',') === 'paths' && params.paths.join(',') === 'D:/music',
      'remove must send only the explicitly checked registered root to the scan service');
    return null;
  }
  if (method === 'pickAndScan') {
    check(request.params.handle.endsWith(String(serviceIds.indexOf(libraryId)).padStart(12, '0')) &&
      Object.keys(params).length === 0, 'scan did not use its service or passed a path');
    return null;
  }
  if (method === 'open' && request.params.handle.endsWith(String(serviceIds.indexOf(managerId)))) {
    check(Object.keys(params).length === 0,'plugin manager open took unexpected arguments');
    calls.push(['openPluginManager']); return null;
  }
  if (method === 'editPlaylistTracks') return [];
  if (method === 'getState' || method === 'setVolume' || method === 'setMuted') {
    check(request.params.handle.endsWith(String(serviceIds.indexOf(audioId)).padStart(12,'0')), 'volume did not call the audio output backend');
    if (method === 'getState') return {volume:outputLevel,isMuted:outputMuted};
    if (method === 'setVolume') outputLevel=params.volume;
    if (method === 'setMuted') outputMuted=params.muted;
    return null;
  }
  if (method === 'createPlaylist') return [];
  if (method === 'playlists') return [{ id:'fixture-list', name:playlistTitle, tracks:[dragonTrack,track], trackIds:[92,91] },
    { id:'empty-list', name:'Empty Playlist', tracks:[], trackIds:[] }];
  if (method === 'directories') return ['D:/music'];
  if (method === 'statistics') return { folders: [{ path: 'D:/music', title: 'Music Folder', count: 1, covers: [cover, otherCover, ...Array.from({ length: 28 }, (_, i) => ({ id: 100 + i, artwork: 'cache:extra-' + i }))] }],
    albums: [{ name: albumName, count: 1, cover }], artists:[{name:artistName,count:dragonPreview ? 2 : 1,...(dragonPreview ? {cover} : {})}], folderTrackCount: 1 };
  if (method === 'list' && denseWall) return Array.from({length:839}, (_, i) => ({
    id:1000+i, path:'D:/music/dense-'+i+'.flac', title:'Dense Track '+i, artist:['Artist'],
    artwork:'cache:dense-'+i, duration:154
  }));
  if (method === 'listAlbumTracks' && previewArtwork.length) return [{...track, title:albumName, artist:[${JSON.stringify(eggPreview ? '张紫宁' : '赵婧汐')}]}];
  if (dragonPreview && method === 'listArtistTracks') return [track,dragonTrack];
  if (['list', 'listFolderTracks', 'listAlbumTracks', 'listArtistTracks'].includes(method)) return [track];
  if (method === 'open') {
    const attempt = (attemptsByArtwork.get(params.artwork) ?? 0) + 1;
    attemptsByArtwork.set(params.artwork, attempt);
    if (params.artwork === wrappedCover && attempt === 1) return null;
    if (params.artwork === wrappedCover && attempt === 2) {
      return { id: '10000000-0000-4000-8000-000000000002', url: 'data:image/png;base64,AAAA' };
    }
    return { id: '10000000-0000-4000-8000-000000000000', url: previewArtwork[params.artwork === 'cache:other' ? 1 : 0] || image };
  }
  if (method === 'startQueue') {
    queued.clear();
    params.tracks.forEach(track => queued.set(track.path, track));
    queueMode = params.playbackMode;
    if (stateSubscription) publishPlayback(params.requestedSource ?? params.tracks[0]?.path, true);
    publishQueue(true);
  }
  if (method === 'palette') return ${JSON.stringify(previewColors)};
  if (method === 'showNotification') return null;
  if (method === 'play') {
    if (failFoliaPlay) return null;
    check(params.track?.path, 'play must use a track, not an index');
    if (stateSubscription) publishPlayback(params.track.path, true, params.track.duration ?? 154);
  }
  if (method === 'replaceQueue') {
    queued.clear();
    params.tracks.forEach(track => queued.set(track.path, track));
    queueMode = params.playbackMode;
    publishQueue(true);
  }
  if (method === 'append' || method === 'insertNext') {
    queued.set(params.track.path, params.track);
    publishQueue(true);
  }
  if (method === 'setPlaybackMode') { queueMode = params.playbackMode; publishQueue(true); return null; }
  if (['readQueue','startQueue','append','insertNext'].includes(method)) return queueSnapshot();
  if (method === 'resolve') return { defaultFormat:'lrc', lyrics:[{format:'lrc',content:'test lyrics'}] };
  if (method === 'parseLyrics') return [{time:1,text:'First lyric'},{time:8,text:'Playing lyric'},{time:15,text:'Next lyric'}];
  if (method === 'addFavorite') liked = [{ id:'favorite-1', track:params.track }];
  if (method === 'removeFavorite') liked = [];
  if (['favorites','addFavorite','removeFavorite'].includes(method)) return { items:liked };
  if (method === 'readState') return { currentPath: null, isPlaying: false, position: 132, duration: null };
  if (method === 'readCurrent') return savedSession ? { source: track.path, track, position: savedPosition } : null;
  if (method === 'seek' && savedSession) { savedPosition=params.seconds; return null; }
  return null;
}
function queueSnapshot() { return { playbackMode: queueMode, tracks: [...queued.values()], sources: queueMode === 'shuffle' ? [...queued.keys()].reverse() : [...queued.keys()] }; }
function publishQueue(full = false) {
  if (queueSubscription) port.postMessage({ type: 'mono.remote.event', session: 'test-session', subscriptionId: queueSubscription,
    sequence: ++published, data: full ? queueSnapshot() : null });
}
function publishPlayback(currentPath, isPlaying, duration = 154) {
  if (currentPath) savedSession = false;
  port.postMessage({ type: 'mono.remote.event', session: 'test-session', subscriptionId: stateSubscription,
    sequence: ++published, data: { currentPath, isPlaying, position: 10, duration, speed: 1 } });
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
      try {
        const value = data(request);
        const rejected = failFoliaPlay && request.params?.method === 'play';
        port.postMessage(rejected ? {code: 6, message:'Test playback failed', data:null, requestId:request.requestId}
          : { code: 1, message: '', data: value, requestId: request.requestId });
      }
      catch (error) { document.body.dataset.result = error.message; }
    };
    const method = request.params?.method;
    if (method === 'startQueue' && rejectStartQueue) {
      rejectStartQueue = false;
      capturedStartQueue = request;
      port.postMessage({code:6,message:'Test startQueue failed',data:null,requestId:request.requestId});
      return;
    }
    if (method === 'replaceQueue' && holdQueueReplacement) {
      holdQueueReplacement = false;
      pendingQueueReplacement = request;
      return;
    }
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
    if (previewArtwork.length) {
      q('#routes [data-page="' + (artistPreview ? 'artists' : 'albums') + '"]').click();
      const selector = '[aria-label="打开 ' + (artistPreview ? artistName : albumName) + '"]';
      await until(() => q(selector), 'preview collection missing');
      q(selector).click();
      if (artistPreview) {
        await until(() => !q('#artist-poster').hidden && q('#artist-portrait img').naturalWidth && q('#artist-poster').style.getPropertyValue('--bravais-poster-ground'), 'preview artist poster missing');
      } else {
        await until(() => !q('#album-poster').hidden && q('#album-media img').naturalWidth, 'preview album poster missing');
      }
      document.body.dataset.result = 'pass';
      return;
    }
    if (${Boolean(process.env.MONO_TEST_RAIL_ONLY)}) {
      const box = selector => q(selector).getBoundingClientRect();
      const pos = box('#home-seam-fold').top - box('#seam-content').top;
      check(pos >= 14 && pos <= 18, 'rail top padding differs: '+pos);
      check(box('#folia-source-name').top - box('#home-seam-fold').bottom === 8, 'source gap differs');
      check(box('#routes').bottom < box('[data-page="all"]').top &&
        box('[data-page="all"]').bottom < box('[data-bravais-seam-action="directory"]').top &&
        box('[data-bravais-seam-action="directory"]').bottom < box('#search-button').top, 'rail groups overlap');
      check(q('#routes [data-page="playlists"]').hidden, 'local rail still shows playlists');
      document.body.dataset.result = 'pass';
      return;
    }
    const wallLight = q('#wall-lighting');
    const dimLayer = q('#wall-scroll .bravais-tile-face .lattice-poster-lights-out');
    const changeLighting = value => {
      wallLight.value = value;
      wallLight.dispatchEvent(new frame.contentWindow.Event('change'));
    };
    const dimOpacity = () => Number(frame.contentWindow.getComputedStyle(dimLayer).opacity);
    check(wallLight.value === 'on' && dimOpacity() === 0, 'wall should start lit');
    transparency = q('#scene').dataset.light;
    changeLighting('off');
    await until(() => dimOpacity() > 0.8 && wallConfig.value.wallLighting === 'off', 'lights-out did not dim the poster or persist');
    check(q('#mono-lattice').classList.contains('is-lights-out') && q('#scene').dataset.light === transparency, 'lighting diverged between walls or modified transparency');
    changeLighting('on');
    await until(() => dimOpacity() === 0 && wallConfig.value.wallLighting === 'on', 'lights-on did not restore the wall');
    const posterTint = q('#poster-tint');
    check(posterTint.checked, 'old settings should default to enabled poster tint');
    posterTint.click();
    await until(()=>wallConfig.value.posterTint===false &&
      !q('#scene').classList.contains('has-poster-tint') && !q('#mono-lattice').classList.contains('has-poster-tint'),
      'disabling poster tint did not update both walls and persist');
    posterTint.click();
    await until(()=>wallConfig.value.posterTint===true &&
      q('#scene').classList.contains('has-poster-tint') && q('#mono-lattice').classList.contains('has-poster-tint'),
      're-enabling poster tint did not update both walls');
    await until(() => q('.folia-capsule-title').textContent === 'Test Song'
      && q('#position').textContent === '02:12' && q('#duration').textContent === '02:34',
      'restored track must show its title, position and duration before audio loads');
    check(!q('#seek').disabled && !q('#pause').disabled, 'restored track should seek and resume before audio loads');
    const playedFill=q('.folia-capsule-fill'), fillStyle=frame.contentWindow.getComputedStyle(playedFill);
    const restoredRailStyle=frame.contentWindow.getComputedStyle(playedFill.parentElement);
    check(fillStyle.backgroundColor===frame.contentWindow.getComputedStyle(q('#transport')).color &&
      fillStyle.clipPath.includes('round') && Number.parseFloat(restoredRailStyle.borderRadius)>0 &&
      restoredRailStyle.height==='6px' && !q('.folia-capsule-thumb'),
      'bottom progress must use the original theme color and rounded clipping, without a visible thumb');
    q('#seek').value = '0';
    q('#seek').dispatchEvent(new frame.contentWindow.Event('change'));
    await until(() => savedPosition === 0 && q('#position').textContent === '00:00', 'restored position could not be moved to zero');
    q('#seek').value = '37';
    q('#seek').dispatchEvent(new frame.contentWindow.Event('change'));
    await until(() => savedPosition === 37 && q('#position').textContent === '00:37', 'seek at zero did not update the restored position');
    check(!calls.some(([method]) => ['play','resume','startQueue'].includes(method)), 'seeking from zero started playback');
    const restoredCapsule = q('#transport'), chromeWindow = frame.contentWindow;
    const restorePointer = type => restoredCapsule.dispatchEvent(new chromeWindow.PointerEvent(type,{pointerType:'mouse'}));
    restorePointer('pointerenter');
    await until(()=>restoredCapsule.classList.contains('is-capsule-expanded'), 'restored capsule did not expand');
    const lyricsBeforeRestore = calls.filter(([name])=>name==='openPlayback').length;
    q('.folia-capsule-title').click();
    await until(()=>calls.filter(([name])=>name==='openPlayback').length===lyricsBeforeRestore+1,
      'restored title did not open Mono lyrics without loaded audio');
    check(!calls.some(([method])=>['play','resume','startQueue','replaceQueue'].includes(method)),
      'opening restored lyrics started playback or changed the queue');
    const savedQueue = [...queued], savedMode = queueMode;
    queued.clear(); publishQueue(true);
    await until(()=>q('#next').disabled && q('#previous').disabled,'empty queue still exposed transport arrows');
    q('#next').click(); q('#previous').click();
    check(!calls.some(([name])=>name==='next'||name==='previous'),'empty queue called native step');
    queueMode = 'repeat'; queued.set(track.path,track); queued.set(staleTrack.path,staleTrack); publishQueue(true);
    await until(()=>!q('#next').disabled && !q('#previous').disabled,'restored non-empty queue did not enable native step');
    q('#previous').click();
    await until(()=>calls.some(([name])=>name==='previous'),'restored previous did not call Mono');
    await new Promise(resolve=>setTimeout(resolve,40));
    q('#next').click();
    await until(()=>calls.some(([name])=>name==='next'),'restored next did not call Mono');
    queued.clear(); for (const [key,value] of savedQueue) queued.set(key,value);
    queueMode = savedMode; publishQueue(true);
    restorePointer('pointerleave');
    await until(()=>!restoredCapsule.classList.contains('is-capsule-expanded'),'restored capsule did not collapse');
    const glowSlider=q('#wall-brightness'), tintSlider=q('#poster-tint-strength');
    const writeSlider = (slider,value) => { slider.value=String(value); slider.dispatchEvent(new frame.contentWindow.Event('input')); };
    writeSlider(glowSlider,72);
    check(q('#scene').style.getPropertyValue('--folia-open-brightness')==='0.72' && wallConfig.value.wallBrightness===undefined,
      'brightness drag must preview without saving');
    glowSlider.dispatchEvent(new frame.contentWindow.Event('change'));
    await until(()=>wallConfig.value.wallBrightness===72,'brightness did not persist');
    changeLighting('off');
    await until(()=>q('#wall-brightness-field').hidden && !q('#scene').hasAttribute('data-folia-dim-lit-wall'),
      'lights off must keep its original behavior');
    changeLighting('on');
    await until(()=>!q('#wall-brightness-field').hidden && glowSlider.value==='72','restored brightness was lost');
    writeSlider(tintSlider,32);
    check(q('#scene').style.getPropertyValue('--folia-tint-level')==='0.32' &&
      q('#scene').style.getPropertyValue('--folia-open-brightness')==='0.72','tint preview changed brightness');
    tintSlider.dispatchEvent(new frame.contentWindow.Event('change'));
    await until(()=>wallConfig.value.posterTintStrength===32,'tint strength did not persist');
    const fold = q('#home-seam-fold');
    const beforeFold = q('#seam').clientWidth;
    check(fold.querySelectorAll('svg path').length === 8 && fold.querySelector('path').getAttribute('d')==='M2 12h6' && frame.contentWindow.getComputedStyle(fold).backgroundColor==='rgba(0, 0, 0, 0)', 'home fold icon did not match source');
    fold.click();
    await until(() => q('#seam').style.width==='0px' && q('#seam').style.visibility==='hidden' && !q('#seam-recenter').hidden, 'home rail was not folded');
    const foldedTab = q('#seam-recenter'), foldedStyle = frame.contentWindow.getComputedStyle(foldedTab);
    check(foldedTab.textContent === '书库' && foldedStyle.writingMode==='vertical-rl' &&
      foldedStyle[foldedTab.dataset.side]==='0px' && Math.abs(parseFloat(foldedStyle.top)-q('#scene').clientHeight/2)<1,
      'folded home did not use Folia’s flush vertical book tab');
    check(frame.contentWindow.getComputedStyle(foldedTab,'::after').backgroundImage.includes('145deg') &&
      foldedStyle.backgroundColor===frame.contentWindow.getComputedStyle(q('#seam')).backgroundColor,
      'folded tab and seam do not share Folia paper and tint');
    foldedTab.click();
    await until(() => q('#seam').clientWidth===beforeFold && !q('#seam[data-mono-seam-opening]'), 'home rail did not reopen');
    check([...frame.contentDocument.styleSheets].some(sheet => sheet.href?.endsWith('upstream/bravais.css')), 'Folia styles did not load');
    check(q('#seam').getBoundingClientRect().left > 300, 'center seam is misplaced');
    check(frame.contentDocument.querySelectorAll('.poster').length <= 320, 'too many mounted cards');
    const managerEntry = q('#folia-manager-entry');
    if (${nativeSettings}) {
      await until(() => !managerEntry.hidden, 'Folia plugin manager entry did not become visible');
      check(!calls.some(([method]) => method === 'openPluginManager'), 'Folia opened plugin manager without user action');
      check(frame.contentWindow.getComputedStyle(managerEntry).bottom === frame.contentWindow.getComputedStyle(q('#transport')).bottom,
        'Folia plugin manager entry did not align with playback');
      const managerStyle = frame.contentWindow.getComputedStyle(managerEntry);
      check(managerStyle.backgroundColor === 'rgba(255, 255, 255, 0.08)' &&
        managerStyle.backdropFilter === 'blur(8px)' && managerStyle.borderRadius === '50%' &&
        frame.contentWindow.getComputedStyle(managerEntry.querySelector('svg')).width === '17px',
        'Folia manager button did not match the native settings background and size');
      managerEntry.click();
      await until(() => calls.filter(([method]) => method==='openPluginManager').length === 1,
        'Folia plugin icon did not call native panel service');
    } else check(managerEntry.hidden,'missing service exposed broken manager button');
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
    const tileSizes = [...field.querySelectorAll('.poster')].map(tile => [parseFloat(tile.style.width),parseFloat(tile.style.height)]);
    check(tileSizes.some(([width,height]) => width !== height) &&
      tileSizes.every(pair => pair.every(size => Number.isInteger((size + 8) / 136))),
      'Bravais tiles must keep the original slot dimensions (the gap is not part of the card)');

    await until(() => attemptsByArtwork.get(wrappedCover) === 3 &&
      [...frame.contentDocument.querySelectorAll('.poster img')].some(img => img.complete && img.naturalWidth > 0 && img.getAttribute('src') === image),
      'original cover did not retry both the open and image failures');
    check(!calls.some(([name, args]) => name === 'open' && args.artwork === thumb),
      'ordinary wall poster rewrote the original reference to a thumbnail');
    const watched = [...frame.contentDocument.querySelectorAll('#wall-left > .poster, #wall-right > .poster')];
    const churn = new win.MutationObserver(() => {});
    churn.observe(q('#wall-left'), { childList: true }); churn.observe(q('#wall-right'), { childList: true });
    const panTransform = left.style.transform;
    const nudge = deltaX => field.dispatchEvent(new win.WheelEvent('wheel', {deltaX, deltaMode:0, bubbles:true, cancelable:true}));
    nudge(9); await until(() => left.style.transform !== panTransform, 'small pan did not move the wall');
    nudge(-9); await new Promise(r => win.requestAnimationFrame(r));
    check(watched.every(tile => tile.isConnected) && !churn.takeRecords().length, 'small pan replaced the buffered tiles');
    churn.disconnect();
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
    check(calls.filter(([name,args]) => name === 'open' && args.artwork === wrappedCover).length === 3,
      'returning across the repeated wall reopened the same original image after recovery');
    check(artPeak > 0 && artPeak <= 4, 'open and close requests exceeded the artwork budget');
    key('Home');
    key('ArrowRight');
    const folderRailCenter = () => {
      const rect=q('#seam').getBoundingClientRect();
      return (rect.left+rect.right)/2;
    };
    const folderOrigin=folderRailCenter();
    check(field.clientWidth/2-folderOrigin>55,'fixture did not move the home seam away from the center');
    q('[aria-label="打开 Music Folder"]').click();
    await until(() => q('[aria-label="展开 Test Song"]'), 'folder tracks not mounted');
    await until(() => !q('#seam[data-mono-seam-opening]'), 'folder rail did not settle');
    check(Math.abs(folderRailCenter()-folderOrigin)<5,'folder expansion moved the seam away from its visible anchor');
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
    const star = focus.querySelector('[data-bravais-action="save-to-playlist"]');
    await until(() => !star.hidden, 'playlist action missing');
    check(!calls.some(([name]) => name === 'playlists'), 'playlist data was fetched before opening the picker');
    star.click();
    await until(() => q('.bravais-song-playlists[open] [data-playlist-picker-item="liked"]') &&
      q('.bravais-song-playlists[open] [data-playlist-picker-item="playlist"]'),
      'Folia playlist dialog did not load Mono favorites and playlists');
    check(q('[data-playlist-picker-subject] strong').textContent === track.title, 'picker did not show the selected track');
    const emptyPlaylist = [...frame.contentDocument.querySelectorAll('.bravais-song-playlists[open] [data-playlist-picker-item="playlist"]')]
      .find(item => item.textContent.includes('Empty Playlist'));
    check(emptyPlaylist, 'picker did not show the empty test playlist');
    emptyPlaylist.click();
    await until(() => calls.some(([name,value]) => name === 'editPlaylistTracks' &&
      value.id === 'empty-list' && value.tracks[0].id === 91 && value.add === true) &&
      !q('.bravais-song-playlists[open]'), 'picker did not save through the backend playlist service');
    await until(() => parseFloat(focus.style.width) > 800, 'Bravais expanded card did not settle');
    const bravaisPixels = parseFloat(focus.style.width) * worldScale;
    check(bravaisPixels <= 523, 'expanded cover exceeds the accepted desktop size');
    check(focus.querySelector('[data-bravais-action="open-artist"]').textContent === 'Test Artist' &&
      focus.querySelector('[data-bravais-action="open-album"]').textContent === 'Test Album' &&
      focus.querySelector('.bravais-focus-links').textContent.includes('2:34'), 'focused metadata links or duration missing');
    await until(() => !focus.querySelector('[data-bravais-action="enqueue"]').hidden, 'queue capability not shown');
    focus.querySelector('[data-bravais-action="enqueue"]').click();
    await until(() => focus.querySelector('[data-bravais-action="enqueue"]').textContent.includes('已在队列'), 'queue status did not update after append');
    check(!calls.some(([name]) => ['play','playTrackById','playQueueIndex','startQueue'].includes(name)), 'single click started playback');
    const more = focus.querySelector('[data-bravais-action="more"]');
    const menu = focus.querySelector('.bravais-focus-menu');
    const css = node => win.getComputedStyle(node);
    check(css(more).backgroundColor !== 'rgba(0, 0, 0, 0)' &&
      css(focus.querySelector('.bravais-focus-shade')).opacity === '1' &&
      css(focus.querySelector('.bravais-focus-shade')).pointerEvents === 'none', 'expanded controls lack a plate or bottom shade');
    const favorite = menu.querySelector('[data-bravais-action="favorite"]');
    const nextUp = menu.querySelector('[data-bravais-action="queue-next"]');
    check(!more.hidden && menu.hidden && !focus.querySelector('[data-bravais-action="collapse"]'), 'Bravais corners did not match intended controls');
    check(focus.querySelector('.bravais-tile-quick').childElementCount === 1 && !nextUp.hidden,
      'native actions should be in More, not in the quick corner');
    more.click();
    check(!menu.hidden && more.getAttribute('aria-expanded') === 'true', 'More did not open');
    check(menu.parentElement === frame.contentDocument.body && css(menu).position === 'fixed' &&
      css(favorite).fontSize === '13px', 'menu text must not inherit the tilted cover transform');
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
    await until(() => calls.some(([name, params]) => name === 'play' && params.track.id === 91), 'matching queue should still play by track');
    check(!calls.some(([name]) => name === 'replaceQueue' || name === 'playQueueIndex'), 'matching queue was rewritten or played by index');
    await until(() => stateSubscription, 'no playback subscription');
    publishPlayback('d:\\\\MUSIC\\\\SUB\\\\test.flac', true);
    await until(() => q('[aria-label="暂停 Test Song"]'), 'playing track card did not follow host state');
    publishPlayback(track.path, true, null);
    await until(() => q('#seek').disabled && q('#duration').textContent === '00:00', 'unknown duration did not disable seeking');
    const capsule = q('#transport'), capsuleWidth = () => capsule.getBoundingClientRect().width;
    const initialCapsule = capsuleWidth();
    const pointer = kind => capsule.dispatchEvent(new frame.contentWindow.PointerEvent(kind, { pointerType:'mouse' }));
    pointer('pointerenter');
    const quickVisible = () => frame.contentWindow.getComputedStyle(q('#transport .folia-capsule-toolbar')).visibility === 'visible';
    check(!quickVisible(), 'quick tools appeared without dwell');
    if (!${reduced}) await until(() => capsuleWidth() > initialCapsule + 4 && capsuleWidth() < initialCapsule + 90,
      'expanded capsule jumped instead of animating');
    await until(() => capsuleWidth() > initialCapsule + 100 &&
      frame.contentWindow.getComputedStyle(q('#transport .folia-capsule-slots')).visibility === 'visible' && q('#transport .folia-capsule-slots [data-capsule-action="mode"]'), 'player capsule did not expand');
    await until(() => quickVisible() && q('#transport [data-capsule-action="playlist"]')?.getBoundingClientRect().width > 0, 'quick tools did not appear after dwell');
    check(!q('#transport [data-capsule-action="settings"]') &&
      q('#transport [data-capsule-action="playlist"] path')?.getAttribute('d') === star.querySelector('path').getAttribute('d'),
      'quick actions kept a duplicate settings button or used the wrong playlist icon');
    check(!q('#pause').disabled && q('#seek').disabled, 'unknown duration blocked playback controls or allowed seeking');
    const seekCalls = calls.filter(([method]) => method === 'seek').length;
    q('#seek').dispatchEvent(new frame.contentWindow.Event('change'));
    publishPlayback(track.path, true);
    await until(() => !q('#seek').disabled && capsule.classList.contains('is-capsule-expanded'), 'known duration did not restore seeking while expanded');
    check(calls.filter(([method]) => method === 'seek').length === seekCalls, 'disabled seek unexpectedly sent a request');
    const capsuleTitle = q('#transport .folia-capsule-title');
    check(capsuleTitle.tagName === 'BUTTON' && !q('#transport [data-capsule-action="player"]') &&
      !q('#transport .folia-capsule-toolbar [data-capsule-action="mode"]'),
      'clickable song title must replace the duplicate lyrics shortcut without moving mode');
    const beforeQuickLyrics = calls.filter(([name]) => name === 'openPlayback').length;
    capsuleTitle.click();
    await until(() => calls.filter(([name]) => name === 'openPlayback').length === beforeQuickLyrics + 1,
      'song title did not open the existing Mono lyrics page');
    const volumeTool = q('#transport .folia-capsule-toolbar [data-capsule-action="volume"]');
    check(volumeTool && volumeTool.parentElement.firstElementChild === volumeTool, 'volume not at the start of the quick bar');
    check(!calls.some(([name]) => name === 'getState'), 'volume read before opening its controls');
    volumeTool.click();
    await until(() => {
      const range = q('.folia-volume-popup[open] input[type=range]');
      return range && !range.disabled && range.value === '72';
    }, 'volume chooser did not read backend state');
    const volumePanel = q('.folia-volume-popup[open]'), slider = volumePanel.querySelector('input[type=range]');
    slider.value = '35';
    slider.dispatchEvent(new win.Event('input'));
    check(!calls.some(([name]) => name==='setVolume'), 'drag preview wrote to audio backend');
    slider.dispatchEvent(new win.Event('change'));
    await until(() => outputLevel===.35 && !slider.disabled && volumePanel.querySelector('output').textContent==='35%', 'volume change did not commit to audio backend');
    const numeric = volumePanel.querySelector('input[type=number]');
    check(volumePanel.querySelector('.folia-volume-footer').contains(numeric), 'volume input is not beneath the slider');
    check(volumePanel.querySelector('.folia-volume-shortcuts').getBoundingClientRect().bottom <
      volumePanel.querySelector('.folia-volume-frame').getBoundingClientRect().top, 'track shortcuts should be above the palette');
    numeric.value = '26';
    numeric.dispatchEvent(new win.Event('input'));
    check(volumePanel.querySelector('output').textContent === '26%' && slider.value === '26' && outputLevel===.35,
      'numeric volume should preview without a backend write');
    numeric.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Enter'}));
    await until(() => outputLevel===.26 && !numeric.disabled, 'Enter did not use the volume backend');
    volumePanel.querySelector('[data-mute]').click();
    await until(() => outputMuted && volumePanel.querySelector('[data-mute]').getAttribute('aria-pressed') === 'true', 'mute did not use the same audio backend');
    volumePanel.querySelector('[data-close]').click();
    await until(() => !q('.folia-volume-popup'), 'volume chooser teardown did not finish');
    const queueTool = q('#transport .folia-capsule-toolbar [data-capsule-action="queue"]');
    check(queueTool, 'queue belongs in the quick bar');
    queueTool.click();
    await until(() => q('#transport-queue-panel').open, 'the playback bar must retain the normal queue');
    check(q('#mono-lattice').hidden, 'the playback bar queue unexpectedly opened Lattice');
    q('#transport-queue-panel header button').click();
    if (capsule.contains(frame.contentDocument.activeElement)) frame.contentDocument.activeElement.blur();
    pointer('pointerleave');
    await until(() => Math.abs(capsuleWidth() - initialCapsule) < 2, 'player capsule did not collapse again');
    await until(() => !focus.querySelector('[data-bravais-action="enter"]').hidden, 'playback-view arrow missing');
    const isPlaybackMutation = ([name]) => ['play','playTrackById','playQueueIndex','startQueue','pause','resume','seek'].includes(name);
    const beforeBravaisLyrics = calls.filter(isPlaybackMutation).length;
    const openingsBeforeArrow = calls.filter(([name]) => name === 'openPlayback').length;
    const bravaisLyrics = focus.querySelector('[data-bravais-action="enter"]');
    check(bravaisLyrics.getAttribute('aria-label') === '打开 Mono 歌词页', 'Bravais arrow has the wrong hint');
    bravaisLyrics.click();
    await until(() => calls.filter(([name]) => name === 'openPlayback').length === openingsBeforeArrow + 1, 'Bravais arrow did not open native lyrics');
    check(calls.filter(isPlaybackMutation).length === beforeBravaisLyrics, 'Bravais lyrics arrow touched playback or queue');
    q('[aria-label="暂停 Test Song"]').click();
    await until(() => calls.some(([name]) => name === 'pause'), 'did not pause current track');
    publishPlayback(track.path, false);
    await until(() => q('[aria-label="继续播放 Test Song"]'), 'paused track did not show continue');
    q('[aria-label="继续播放 Test Song"]').click();
    await until(() => calls.some(([name]) => name === 'resume'), 'did not resume current track');
    check(calls.filter(([name]) => ['play','playTrackById','playQueueIndex','startQueue'].includes(name)).length === 1, 'pause/resume restarted track');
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
    q('#filter').value = 'Test Song'; q('#filter').dispatchEvent(new Event('input'));
    check(frame.contentDocument.querySelectorAll('.poster').length === 1, 'filtered song repeated across the wall');
    for (let i = 0; i < 8; i++) { key('ArrowDown'); key('ArrowRight'); }
    check(frame.contentDocument.querySelectorAll('.poster').length === 1, 'finite wall escaped its camera range');
    q('#filter').value = 'no matching song'; q('#filter').dispatchEvent(new Event('input'));
    await until(() => !q('.poster'), 'filter leaves old posters');
    q('#back').click(); await until(() => q('[aria-label="打开 Music Folder"]'), 'home return failed');
    await until(()=>!q('#seam[data-mono-seam-opening]'),'home seam did not settle after closing the folder');
    check(Math.abs(folderRailCenter()-folderOrigin)<5,'closing the folder did not restore its original home position');
    check(!calls.some(([name])=>name==='listSources' || name==='updateSearchHistory'), 'loaded source or history before opening search');
    q('#search-button').click();
    const sourcePane = q('#folia-source-search');
    const outgoingRail = q('#seam-content');
    check(sourcePane.hidden && ['flip-out','fade-out'].includes(outgoingRail.dataset.bravaisSeamFlip) &&
      outgoingRail.getAnimations().some(anim=>[90,160].includes(anim.effect.getTiming().duration)),
      'search must flip or fade the existing rail first');
    await until(()=>sourcePane.querySelector('.folia-history-key')?.textContent==='Saved keyword','search did not read Mono history');
    await until(()=>sourcePane.hidden === false,'global search did not swap in after the Folia rail flip');
    check(sourcePane.parentElement===q('#seam') && q('#seam-content').getClientRects().length===0,'global search did not replace the Folia seam content');
    await until(()=>Math.abs(q('#seam').getBoundingClientRect().width-300)<2,'search seam did not use Folia’s 300px width');
    check(win.getComputedStyle(q('#seam')).getPropertyValue('--folia-info-tint').trim()==='0' &&
      win.getComputedStyle(sourcePane).backgroundColor==='rgba(0, 0, 0, 0)', 'global search should have one paper surface and no tint');
    const text = sourcePane.querySelector('input');
    text.blur();
    check(win.getComputedStyle(q('#seam')).getPropertyValue('--folia-info-tint').trim()==='0',
      'global search should not gain tint on blur');
    text.focus();
    check(frame.contentDocument.activeElement===text && win.getComputedStyle(text).outlineStyle === 'none' &&
      win.getComputedStyle(text.parentElement).borderRadius === '12px', 'seam search must have only the outer focus border');
    check(win.getComputedStyle(sourcePane.querySelector('.folia-history-row')).borderRadius==='999px','history is not in pills');
    text.value = 'demo search';
    text.dispatchEvent(new win.Event('input',{bubbles:true}));
    check(!calls.some(([name,args])=>name==='search'||(name==='updateSearchHistory'&&args.action==='record')), 'searched or recorded before submit');
    text.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    const workspace = q('#folia-search-workspace');
    await until(()=>workspace.open && workspace.querySelector('.folia-online-title')?.textContent==='Online result', 'search did not render results from the backend');
    check(sourcePane.hidden && workspace.querySelectorAll('.search-source').length===2,'Folia did not show only the enabled sources');
    await until(()=>calls.some(([name,args])=>name==='updateSearchHistory'&&args.action==='record'&&args.keyword==='demo search'),'submitted search not written to history');
    workspace.querySelector('.folia-search-more').click();
    await until(()=>workspace.querySelectorAll('.folia-online-row').length===2 && calls.some(([name,args])=>name==='search'&&args.cursor==='fixture-cursor'),'source cursor was not forwarded');
    workspace.querySelectorAll('.search-source')[1].click();
    await until(()=>workspace.querySelectorAll('.folia-online-row').length===1 && calls.some(([name,args])=>name==='search'&&args.sourceId==='fixture-second'&&!args.cursor),'source switch did not fetch a fresh page');
    workspace.querySelector('.search-close').click();
    q('#search-button').click();
    await until(()=>!sourcePane.hidden && sourcePane.querySelector('.folia-history-key')?.textContent==='demo search','recorded keyword not available on reopen');
    sourcePane.querySelector('.folia-history-remove').click();
    await until(()=>sourcePane.querySelector('.folia-history-key')?.textContent==='Saved keyword','history item was not removed');
    sourcePane.querySelector('[data-close-seam]').click();
    await until(()=>sourcePane.hidden && !q('#seam-content').inert &&
      !q('#seam-content').hasAttribute('data-folia-search-motion'),'search close did not flip back to the home seam');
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
      check(q('#eyebrow').hidden && q('#title').textContent==='本地' && q('#routes [data-page="'+kind+'"]').getAttribute('aria-current')==='true', 'home branding should be hidden without changing the selected tab');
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
    await until(() => q('#album-poster').style.getPropertyValue('--bravais-album-accent'), 'album did not use cover colors');
    check(q('#album-back svg') && q('#album-crumb').textContent === 'Test Album' &&
      q('#album-library').textContent === '书库', 'album navigation did not use the original-style crumbs');
    const posterWidth = q('#album-poster').offsetWidth;
    const sticker = q('#album-media'), scrap = q('#album-scrap').parentElement;
    check(sticker.offsetWidth >= posterWidth * .15 && sticker.offsetWidth <= posterWidth * .25 &&
      sticker.offsetWidth === sticker.offsetHeight && win.getComputedStyle(scrap).writingMode === 'vertical-rl' &&
      scrap.textContent.includes('专辑') && q('#album-scrap').textContent === 'Test Album' &&
      q('#album-title').getBoundingClientRect().top < q('#album-artist').getBoundingClientRect().top,
      'album information does not follow the sticker, title and action layout');
    check(!q('#album-shuffle') && q('#album-play').textContent.includes('播放全部'), 'album still has a shuffle split button');
    q('#album-more').click();
    check(!q('#album-more-menu').hidden, 'album more menu not shown');
    q('#album-fold').click();
    await until(() => q('#album-poster').hidden && !q('#all-songs-spine').hidden && !q('#seam[data-mono-seam-opening]'), 'album could not fold to its spine');
    check(q('#all-songs-expand').textContent === 'Test Album', 'collapsed album lost its title');
    q('#all-songs-expand').click();
    await until(() => !q('#album-poster').hidden && q('#all-songs-spine').hidden && !q('#seam[data-mono-seam-opening]'), 'album could not reopen from its spine');
    check(q('#album-title').textContent === 'Test Album' && frame.contentDocument.activeElement === q('#album-more'), 'unfold did not restore the same album or keyboard focus');
    const posterButtonSpecs = selector => {
      const button = q(selector), style = win.getComputedStyle(button), icon = win.getComputedStyle(button.querySelector('svg'));
      return [style.minHeight,style.fontSize,style.borderRadius,style.padding,icon.width,icon.height].join('/');
    };
    const albumButtonSpecs = ['#album-play','#album-enqueue','#album-list','#album-filter','#album-more'].map(posterButtonSpecs);
    check(q('#album-list').offsetWidth === q('#album-list').offsetHeight, 'album toolbar icon button is not square');
    q('#album-list').click();
    check(!q('#all-songs-list-panel').hidden, 'album tools did not open the existing song list');
    q('#all-songs-list-close').click();
    q('#album-play').click(); await until(() => calls.some(([name, args]) => name === 'startQueue' && args.tracks[0].id === 91), 'album play all not sent');
    q('#album-enqueue').click(); await until(() => calls.some(([name, args]) => name === 'append' && args.track.id === 91), 'album enqueue not sent');
    const nextBefore = calls.filter(([name])=>name==='next').length;
    q('#next').click(); await until(() => calls.filter(([name])=>name==='next').length===nextBefore+1, 'queue transport not called');
    check(calls.some(([name, params]) => name === 'listAlbumTracks' && params.name === 'Test Album'), 'wrong album request');
    check(q('#position').textContent.startsWith('00:') && q('#position').textContent !== '00:00', 'playback position not reflected');
    q('#album-back').click();
    await until(() => q('[aria-label="打开 Test Album"]'), 'could not return to the album wall');
    if (!${reduced}) await until(() => q('[data-bravais-cover-flight="back"]'), 'cover did not fly back to the originating slot');
    check(!q('#floating-look'), 'duplicate corner wall settings button was rendered');
    if (!${nativeSettings}) {
      q('#look').click();
      await until(() => q('#settings').open, 'legacy wall settings fallback not opened');
      q('#light').value = 'clear'; q('#light').dispatchEvent(new Event('change'));
      check(q('#scene').dataset.light === 'clear', 'transmission setting not applied');
      q('#close-settings').click();
    }
    await until(() => !q('#seam[data-mono-seam-opening]'), 'previous rail did not settle');
    key('Home');
    key('ArrowLeft');
    const collectionRailCenter=()=>{
      const rail=q('#seam');
      return new win.DOMMatrixReadOnly(rail.style.transform).transformPoint({x:rail.clientWidth/2,y:field.clientHeight/2}).x;
    };
    const collectionOrigin=collectionRailCenter(), homeWorld=left.style.transform;
    check(collectionOrigin-field.clientWidth/2>55,'fixture did not move the all-songs origin to the right');
    const narrowWidth=q('#seam').clientWidth, startWall=left.style.transform;
    q('[data-page="all"]').click();
    check(q('[data-bravais-seam-flip="' + (${reduced} ? 'fade-out' : 'flip-out') + '"]'), 'old rail did not animate out');
    if (!${reduced}) await until(() => q('#seam[data-mono-seam-opening]') && q('#seam').clientWidth > narrowWidth+3 && q('#seam').clientWidth < 295 && left.style.transform!==startWall, 'opening never showed an intermediate width while moving the wall');
    await until(() => !q('#seam[data-mono-seam-opening]') && !q('#all-songs-panel').hidden && q('#all-songs-total').textContent.trim() === '1 首', 'all-songs collection not mounted');
    check(q('#seam-content').hidden && q('#seam').clientWidth >= 260, 'all-songs reused the narrow homepage rail');
    check(Math.abs(collectionRailCenter()-collectionOrigin)<5, 'all-songs opening did not retain the right-side rail');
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
    await until(() => calls.some(([name]) => name === 'replaceQueue') &&
      q('[aria-label="暂停 Test Song"]'), 'selected song or queue sync did not complete');
    const replacement = calls.findIndex(([name]) => name === 'replaceQueue');
    const playByTrack = calls.findLastIndex(([name, args]) => name === 'play' && args.track.id === 91);
    const [, selectedQueue] = calls[replacement];
    check(playByTrack >= 0 && playByTrack < replacement &&
      calls.filter(([name]) => name === 'startQueue').length === 3 &&
      selectedQueue.tracks.map(track => track.id).join() === '91' &&
      selectedQueue.playbackMode === 'shuffle' && !queued.has(staleTrack.path) && queued.has(track.path),
      'single-song playback must precede queue replacement without changing shuffle');
    queued.set(staleTrack.path, staleTrack);
    const latestRead = calls.filter(([name]) => name === 'readQueue').length;
    publishQueue();
    await until(() => calls.filter(([name]) => name === 'readQueue').length > latestRead, 'shuffled queue was not read');
    const beforeQueueClick = calls.length;
    const queueButton = () => q('#transport .folia-capsule-toolbar [data-capsule-action="queue"]');
    await until(() => queueButton(), 'playback queue action was missing');
    queueButton().click();
    await until(() => q('#transport-queue-panel').open && q('#transport-queue-panel ol button'), 'queue panel did not open');
    q('#transport-queue-panel ol button').click();
    await until(() => calls.slice(beforeQueueClick).some(([name, args]) => name === 'play' && args.track.id === 91), 'queue panel clicked a shuffled index instead of a track');
    check(!calls.slice(beforeQueueClick).some(([name]) => ['replaceQueue','startQueue','playQueueIndex'].includes(name)) &&
      queued.size === 2 && queueMode === 'shuffle', 'queue panel changed the existing queue');
    queued.delete(staleTrack.path);
    publishQueue();
    q('#all-songs-back').click();
    await until(() => q('#all-songs-panel').hidden && !q('#seam-content').hidden && !q('#seam[data-mono-seam-opening]'), 'collection back did not restore the normal rail');
    check(Math.abs(collectionRailCenter()-collectionOrigin)<5 && left.style.transform===homeWorld, 'all-songs back did not restore the home wall position');
    const latticeTool = q('[data-bravais-seam-action="queue"]');
    publishPlayback(null, false);
    latticeTool.click();
    await until(() => q('#mono-lattice').dataset.wallHandoffPhase === (${reduced} ? 'fading' : 'flipping'), 'missing original-style opening handoff');
    await until(() => !q('#mono-lattice').hasAttribute('data-wall-handoff') && q('#mono-lattice .lattice-poster'), 'home dock did not open the populated Lattice wall');
    const ownGear = q('#mono-lattice #folia-lattice-gear');
    check(ownGear?.querySelector('svg') && !q('#mono-lattice .mono-lattice-settings'),
      'Lattice did not use its own gear, or brought back the sliders');
    if (${nativeSettings}) {
      await until(() => ownGear.title === 'Mono 设置' &&
        calls.filter(([method]) => method==='settingsEntry').at(-1)?.[1] === true,
        'Lattice did not advertise its visible settings gear');
      const openSettingsCalls = calls.filter(([method])=>method==='openSettings').length;
      ownGear.click();
      await until(() => calls.filter(([method]) => method==='openSettings').length === openSettingsCalls+1,
        'Lattice gear did not ask Mono to open native settings');
      check(!q('#settings').open, 'Lattice opened a second settings panel');
    }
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
    const latticeViewportWidth = q('#mono-lattice .lattice-field').clientWidth;
    const expectedLatticeScale = latticeViewportWidth < 640 ? .52 : latticeViewportWidth < 1100 ? .64 : .76;
    check(Math.abs(idleScale - expectedLatticeScale) < .001,'Lattice did not use original width-based scaling');
    const unit = 136 * idleScale;
    const idleCovers = [...idleWorld.querySelectorAll('.lattice-poster:not(.is-expanded)')];
    check(idleCovers.length > 2, 'not enough ordinary queue covers to measure');
    const idleRects = idleCovers.map(cover => {
      const m = new win.DOMMatrixReadOnly(cover.style.transform);
      return { x:m.e, y:m.f, w:parseFloat(cover.style.width), h:parseFloat(cover.style.height) };
    });
    for (const {w,h} of idleRects) {
      for (const pixels of [w * idleScale,h * idleScale]) {
        const span = Math.round(pixels / unit);
        check(span >= 1 && Math.abs(pixels - span * unit) < .1, 'ordinary Lattice cover does not fill its grid: '+[pixels,unit]);
      }
    }
    check(idleRects.some(a => idleRects.some(b => a.x + a.w === b.x && Math.max(a.y,b.y) < Math.min(a.y+a.h,b.y+b.h))),
      'ordinary Lattice covers still have a physical gap');
    wallCover.click();
    await until(() => wallCover.classList.contains('is-expanded'), 'Lattice cover could not expand');
    const latticeWorld = q('#mono-lattice .lattice-world');
    const latticeScale = new win.DOMMatrixReadOnly(win.getComputedStyle(latticeWorld).transform).a;
    const latticePixels = parseFloat(wallCover.style.width) * latticeScale;
    check(Math.abs(latticePixels - 808 * expectedLatticeScale) <= .1 && bravaisPixels <= 523,
      'Lattice expanded size or ordinary Bravais size was incorrect: ' + [latticePixels, bravaisPixels]);
    const beforeLatticePlay = calls.length;
    wallCover.querySelector('.mono-lattice-play').click();
    await until(() => calls.slice(beforeLatticePlay).some(([name, params]) => name === 'play' && params.track.id === 91), 'Lattice did not play by track');
    check(!calls.slice(beforeLatticePlay).some(([name]) => ['replaceQueue','startQueue','playQueueIndex'].includes(name)), 'Lattice changed queue contents or played by index');
    publishPlayback(track.path, true);
    await until(() => {
      const playing = q('#mono-lattice .lattice-poster.is-expanded.is-current');
      return playing?.classList.contains('has-live-lyrics') && playing.querySelector('.mono-lattice-lyrics strong')?.textContent === 'Playing lyric' &&
        playing.querySelector('.mono-lattice-play').title === '暂停';
    }, 'Lattice did not focus the playing song with timed lyrics and inline transport');
    const bigCard = q('#mono-lattice .is-expanded.is-current');
    check(bigCard.querySelector('.mono-lattice-lyric-lines')?.children.length === 5, 'Lattice did not reserve Folia’s five lyric lines');
    bigCard.dispatchEvent(new win.PointerEvent('pointerenter',{pointerType:'mouse'}));
    const inlineChrome = bigCard.querySelector('.lattice-chrome');
    const clockText = inlineChrome.querySelector('output');
    check(clockText.textContent === '00:20 / 02:34' || /^[0-9]{2}:[0-9]{2} [/] 02:34$/.test(clockText.textContent),
      'Lattice duration was not formatted with leading zeroes');
    check(win.getComputedStyle(clockText).fontSize==='12px','Lattice duration did not use the source font size');
    const extraControls = inlineChrome.querySelector('.lattice-chrome-actions');
    const [skipBack, modeSwitch, secondaryLike, skipNext] = extraControls.querySelectorAll('button');
    check(inlineChrome.classList.contains('is-revealed') && !extraControls.parentElement.inert &&
      !skipBack.disabled && !skipNext.disabled && !modeSwitch.hidden,
      'Folia Lattice transport did not reveal supported actions');
    const beforeSkips = calls.length;
    skipBack.click(); skipNext.click();
    await until(() => ['previous','next'].every(action => calls.slice(beforeSkips).some(([name]) => name === action)),
      'Lattice previous/next did not reach Mono queue');
    const initialMode = queueMode;
    const knownModes = ['shuffle','repeat','fixed'];
    const beforeMode = calls.length;
    const initialGlyph = modeSwitch.querySelector('path').getAttribute('d');
    modeSwitch.dispatchEvent(new win.PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse'}));
    check(inlineChrome.classList.contains('is-revealed'),'mode pointerdown hid the focused controls');
    modeSwitch.click();
    const expectedMode = knownModes[(knownModes.indexOf(initialMode)+1)%knownModes.length];
    await until(() => queueMode === expectedMode && modeSwitch.dataset.mode === expectedMode && !modeSwitch.disabled,
      'Lattice mode change did not roundtrip through Mono');
    check(modeSwitch.querySelector('path').getAttribute('d') !== initialGlyph &&
      calls.slice(beforeMode).filter(([name])=>name==='setPlaybackMode').length === 1 &&
      bigCard === q('#mono-lattice .is-expanded.is-current') && inlineChrome.classList.contains('is-revealed'),
      'mode icon failed to change or switching replaced the playing card');
    for (let step=1; step<3; step++) {
      const nextMode = knownModes[(knownModes.indexOf(expectedMode)+step)%knownModes.length];
      modeSwitch.click();
      await until(() => queueMode===nextMode && modeSwitch.dataset.mode===nextMode && !modeSwitch.disabled,
        'Lattice mode button did not complete a three-mode cycle');
    }
    queueMode='once'; publishQueue(true);
    await until(() => modeSwitch.dataset.mode==='once' && !modeSwitch.disabled, 'Lattice did not show the external queue mode');
    modeSwitch.click();
    await until(() => queueMode==='shuffle' && modeSwitch.dataset.mode==='shuffle' && !modeSwitch.disabled,
      'Lattice did not return to native three-mode cycle after an external mode');
    queueMode=initialMode; publishQueue(true);
    await until(() => modeSwitch.dataset.mode===initialMode, 'Lattice mode did not follow an external update');
    const latticeFavorite = bigCard.querySelector('.mono-lattice-like');
    check(bigCard.querySelectorAll('.mono-lattice-actions button').length === 1 &&
      bigCard.querySelector('.mono-lattice-actions .mono-lattice-playlist') &&
      !bigCard.querySelector('.mono-lattice-actions [aria-pressed]'),
      'Lattice top row should contain only playlist');
    const isLiked = latticeFavorite.getAttribute('aria-pressed') === 'true';
    const beforeLike = calls.length;
    latticeFavorite.click();
    await until(() => latticeFavorite.getAttribute('aria-pressed') === String(!isLiked) &&
      calls.slice(beforeLike).some(([name]) => name === (isLiked ? 'removeFavorite' : 'addFavorite')),
      'Lattice corner star did not toggle via Mono favorite service');
    check(win.getComputedStyle(latticeFavorite.querySelector('svg')).fill === (isLiked ? 'none' : 'rgb(255, 83, 94)'),
      'Lattice corner favorite does not reflect the confirmed red-star state');
    latticeFavorite.click();
    await until(() => latticeFavorite.getAttribute('aria-pressed') === String(isLiked),
      'Lattice corner star failed to restore original state');
    check(bigCard.querySelector('.mono-lattice-playlist').getAttribute('aria-label') === '加入歌单',
      'Lattice favorite removed the separate playlist action');
    bigCard.dispatchEvent(new win.PointerEvent('pointerleave',{pointerType:'mouse'}));
    check(!inlineChrome.classList.contains('is-revealed') && extraControls.parentElement.inert,
      'Lattice inline controls did not return to compact state');
    const beforeLatticeLyrics = calls.filter(isPlaybackMutation).length;
    const openCount = calls.filter(([name]) => name === 'openPlayback').length;
    const latticeLyrics = q('#mono-lattice .is-expanded.is-current .mono-lattice-open-player');
    check(!latticeLyrics.hidden && latticeLyrics.title === bravaisLyrics.title, 'Lattice arrow did not use the common lyrics hint');
    latticeLyrics.click();
    await until(() => calls.filter(([name]) => name === 'openPlayback').length > openCount, 'Lattice arrow did not open native lyrics');
    check(calls.filter(isPlaybackMutation).length === beforeLatticeLyrics, 'Lattice lyrics arrow touched playback or queue');
    const lyricOverlay = bigCard.querySelector('.mono-lattice-lyrics');
    const lyricFontSize = win.getComputedStyle(lyricOverlay).fontSize;
    check(parseFloat(lyricFontSize)>24,'Lattice lyrics stayed at the provisional minimum font size');
    const scrub = q('#mono-lattice .is-expanded.is-current input');
    check(!scrub.disabled, 'current song must allow seeking');
    scrub.value = '25'; scrub.dispatchEvent(new win.Event('change'));
    await until(() => calls.some(([name,args])=>name==='seek' && args.seconds === 25), 'inline progress did not seek through Mono');
    const motion = !win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const latticeLocate = q('#mono-lattice .mono-lattice-locate');
    const sameFloatingButtonSurface = (locator, reference) => {
      const actual = win.getComputedStyle(locator), expected = win.getComputedStyle(reference);
      return ['backgroundColor', 'backdropFilter', 'borderTop', 'boxShadow'].every(prop => actual[prop] === expected[prop]);
    };
    check(sameFloatingButtonSurface(latticeLocate, ownGear), 'Lattice locate background differs from settings');
    const assertLocatorColumn = locator => {
      if (managerEntry.hidden) return;
      const upper = locator.getBoundingClientRect(), lower = managerEntry.getBoundingClientRect();
      check(Math.abs((upper.left+upper.right-lower.left-lower.right)/2)<.5 &&
        lower.top-upper.bottom>=7, 'locator is not directly above the plugin button');
    };
    assertLocatorColumn(latticeLocate);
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
    check(q('#artist-crumb').textContent === 'Test Artist' && q('#artist-poster .bravais-seam-back svg') &&
      q('#artist-poster .artist-local').textContent.includes('Test Artist') &&
      q('#artist-poster .bravais-poster-meta').textContent === '1 首歌 · 1 张专辑', 'original-style artist breadcrumb or metadata missing');
    await until(() => q('#artist-poster').style.getPropertyValue('--bravais-poster-ground'), 'artist did not tint from the current cover');
    check(q('#scene').style.getPropertyValue('--mono-artist-wall-tint') &&
      q('#artist-sample-0 img').naturalWidth, 'artist did not reuse art for the wall palette');
    check(!q('#artist-shuffle') && !q('#artist-info') && !q('.artist-info-dialog') &&
      q('#artist-play').textContent.includes('播放热门') && q('#artist-enqueue').textContent.includes('加入队列'),
      'artist page still has unwanted controls or lost playback buttons');
    const artistButtonSpecs = ['#artist-play','#artist-enqueue','#artist-list','#artist-poster .bravais-poster-filter','#artist-more'].map(posterButtonSpecs);
    check(artistButtonSpecs.every((value,index) => value === albumButtonSpecs[index]) &&
      q('#artist-list').offsetWidth === q('#artist-list').offsetHeight,
      'artist and album button sizes diverged: '+JSON.stringify([artistButtonSpecs,albumButtonSpecs]));
    q('#artist-list').click();
    check(!q('#all-songs-list-panel').hidden && q('#all-songs-list-entries').textContent.includes('Test Song'), 'artist song list is empty');
    q('#all-songs-list-close').click();
    check(frame.contentDocument.activeElement === q('#artist-list'), 'artist list did not return focus');
    q('#artist-more').click();
    check(!q('#artist-more-menu').hidden && q('#artist-more').getAttribute('aria-expanded') === 'true',
      'artist more menu did not open');
    key('Escape');
    check(q('#artist-more-menu').hidden && frame.contentDocument.activeElement === q('#artist-more'),
      'Escape did not close the artist menu or restore focus');
    q('#artist-more').click();
    q('#artist-fold').click();
    await until(() => q('#artist-poster').hidden && !q('#all-songs-spine').hidden && !q('#seam[data-mono-seam-opening]'),
      'artist poster could not fold');
    check(q('#all-songs-expand').textContent === 'Test Artist' && q('[aria-label="打开 Test Album"]'),
      'folding lost the current artist or cover wall');
    q('#all-songs-expand').click();
    await until(() => !q('#artist-poster').hidden && q('#all-songs-spine').hidden && !q('#seam[data-mono-seam-opening]'),
      'artist poster could not reopen');
    check(q('#artist-crumb').textContent === 'Test Artist' && frame.contentDocument.activeElement === q('#artist-more'),
      'unfold did not restore the artist and focus');
    const bravaisLocate = q('#bravais-locate');
    check(!bravaisLocate.hidden && bravaisLocate.dataset.gridLocate === 'here' &&
      bravaisLocate.querySelector('svg').innerHTML === latticeLocate.querySelector('svg').innerHTML, 'Bravais did not expose the common Folia locate control');
    check(sameFloatingButtonSurface(bravaisLocate, managerEntry), 'Bravais locate background differs from plugin management');
    assertLocatorColumn(bravaisLocate);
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
    q(' [data-page="home"]'.trim()).click();
    await until(() => !q('#seam[data-mono-seam-opening]') && !q('#seam-content').hidden && q('#artist-poster').hidden, 'home did not settle after leaving artist detail');
    const brand = q('#folia-source-name'), local = q('#folia-source-local');
    const directory = '[data-bravais-seam-action="directory"]', panel = '#folia-home-directory';
    const dir = selector => q(panel+' '+selector);
    const importer = '[data-bravais-seam-action="import-folder"]';
    await until(() => q(importer), 'folder import button did not mount');
    if (${nativeSettings}) {
      await until(() => !q(importer).hidden, 'host-supported folder import did not show');
      q(importer).click();
      await until(() => calls.filter(([method]) => method === 'pickAndScan').length === 1, 'folder import did not call the scan plugin');
    } else check(q(importer).hidden,'unsupported host exposed import action');
    q(directory).click();
    await until(() => dir('.folia-directory-row strong')?.textContent === 'music', 'folder directory did not use library roots');
    dir('.folia-directory-row button').click();
    await until(() => [...frame.contentDocument.querySelectorAll(panel+' .folia-directory-row strong')].some(node => node.textContent === 'Sub'),
      'folder directory did not show nested folders');
    const folderTile = '[aria-label="打开 Music Folder"]';
    const covers = () => [...frame.contentDocument.querySelectorAll('#wall-scroll .poster')];
    await until(() => q(folderTile)?.classList.contains('is-directory-dimmed') &&
      covers().length === 2 && q('#seam').getBoundingClientRect().width > 390, 'directory did not open a finite wall and dim all cards');
    await until(()=>Math.abs(q('#seam').getBoundingClientRect().width-420)<2,'directory seam did not use Folia’s 420px width');
    check(q('#seam-content').inert && q('#seam-content').getClientRects().length===0 &&
      q('#search-button').getClientRects().length===0, 'home controls are still drawn beneath the directory panel');
    let folderPanelStyle = win.getComputedStyle(q(panel));
    check(folderPanelStyle.paddingLeft === '22px' && folderPanelStyle.backgroundColor === 'rgba(0, 0, 0, 0)' &&
      win.getComputedStyle(q('#seam')).backgroundImage === 'none','directory must use 22px insets and a single layer of Folia theme paper');
    const sceneGlow = win.getComputedStyle(q('#scene')).backgroundImage;
    check((sceneGlow.match(/radial-gradient/g) || []).length === 2 &&
      !win.getComputedStyle(q('#wall-left')).backgroundImage.includes('radial-gradient'),'wall glow must be fixed on the viewport root');
    const seamTint = () => Number(win.getComputedStyle(q('#seam'),'::after').opacity);
    check(win.getComputedStyle(q('#seam'),'::after').backgroundImage.includes('145deg') &&
      win.getComputedStyle(q('#seam'),'::after').pointerEvents === 'none','directory has no Folia tint overlay');
    dir('[type=search]').focus();
    await until(()=>dir('[type=search]').matches(':focus-visible') && seamTint()===0,'directory tint must clear when the search field is focused');
    dir('[type=search]').blur();
    const stage = q('#scene');
    stage.classList.remove('has-poster-tint');
    check(win.getComputedStyle(q('#seam')).getPropertyValue('--folia-info-tint').trim()==='0','tint remains when poster tint is disabled');
    stage.classList.add('has-poster-tint');
    frame.contentDocument.querySelectorAll(panel+' .folia-directory-row input')[1].click();
    check(dir('[data-remove]').disabled,'checking only a child enabled root removal');
    dir('[data-clear]').click();
    dir('.folia-directory-row input').click();
    await until(() => q(folderTile + '.is-directory-selected [data-bravais-selected]') &&
      !q(folderTile).classList.contains('is-directory-dimmed') && covers().filter(tile=>tile.classList.contains('is-directory-dimmed')).length===1,
      'checking a directory row did not highlight its cover only');
    check(dir('[data-play]').classList.contains('is-primary') && dir('[data-play] svg') &&
      dir('[data-remove]').classList.contains('is-danger') && dir('[data-remove]').disabled === !${nativeSettings} && !dir('[data-enqueue]'),
      'directory actions did not reflect scan-service availability or retained redundant enqueue');
    if (${nativeSettings}) {
      dir('[data-remove]').click();
      await until(() => calls.some(([method]) => method === 'removeFolders'), 'root removal did not call the scan service');
    }
    dir('[data-clear]').click();
    await until(() => !dir('.folia-directory-row input').checked && !q(folderTile + ' [data-bravais-selected]'),
      'clearing the selection did not restore the cover state');
    q(folderTile).click();
    await until(() => dir('.folia-directory-row input').checked && q(folderTile + ' [data-bravais-selected]'),
      'clicking a cover did not update directory selection');
    dir('[data-fold]').click();
    check(q(panel).hidden && q(directory).getAttribute('aria-expanded') === 'false','fold did not return to the local wall');
    await until(() => covers().length > 2 && !covers().some(tile => tile.matches('.is-directory-selected,.is-directory-dimmed')),
      'closing the directory did not restore infinite normal collage');
    q('[data-page="albums"]').click();
    await until(() => q('[data-page="albums"]').getAttribute('aria-current') === 'true' && !q('#scene').classList.contains('is-navigating'), 'album tab did not activate');
    await until(() => q('[aria-label="打开 '+albumName+'"]'), 'album wall not ready');
    q(directory).click();
    await until(() => dir('.folia-directory-row strong')?.textContent === albumName, 'album directory did not group by album');
    check(!dir('.folia-directory-row button'), 'album directory used folder tree controls');
    dir('[type=search]').value='missing directory entry';
    dir('[type=search]').dispatchEvent(new Event('input'));
    check(!dir('.folia-directory-row'),'directory filtering did not remove unmatched rows');
    check(covers().length===0, 'directory filter did not update the wall');
    dir('[type=search]').value='';
    dir('[type=search]').dispatchEvent(new Event('input'));
    dir('[data-all] input').click();
    check(!dir('[data-create]').disabled && dir('[data-count]').textContent.includes('1 首歌曲'),'album selection count did not update');
    dir('[data-create]').click();
    dir('[type=text]').value='Directory selection';
    dir('[data-confirm-create]').click();
    await until(() => calls.some(([method,value]) => method === 'createPlaylist' &&
      value.name === 'Directory selection' && value.tracks.length === 1 && value.tracks[0].id === 91), 'selected album did not reach native playlist service');
    await until(() => dir('[data-create-form]').hidden, 'playlist action did not finish');
    dir('[data-close]').click();
    check(q(panel).hidden && !q('#seam-content').inert && q('#search-button').getClientRects().length>0,
      'home controls were not restored when the directory closed');
    q('[data-page="artists"]').click();
    await until(() => q('[aria-label="打开 '+artistName+'"]'), 'artist wall not ready');
    q(directory).click();
    await until(() => dir('.folia-directory-row strong')?.textContent === artistName, 'artist directory did not group by artist');
    dir('.folia-directory-row input').click();
    check(!dir('[data-play]').disabled && !dir('[data-enqueue]'),'artist selection did not enable batch actions');
    await until(() => q('[aria-label="打开 '+artistName+'"] [data-bravais-selected]'), 'artist selection did not highlight its wall cover');
    dir('[data-close]').click();
    q('[data-page="home"]').click();
    await until(() => q('[aria-label="打开 Music Folder"]'), 'local folder wall did not return');
    check(q('#back').hidden, 'home retained an extra history back button');
    for (const back of frame.contentDocument.querySelectorAll('#seam .bravais-seam-back')) {
      check(back.querySelector('svg path')?.getAttribute('d') === 'm15 18-6-6 6-6', 'different back chevron');
      check(frame.contentWindow.getComputedStyle(back).width === '32px', 'different back size');
    }
    const bounds = selector => q(selector).getBoundingClientRect();
    const homePaneBox = bounds('#seam-content');
    const foldTop = bounds('#home-seam-fold').top - homePaneBox.top;
    check(foldTop >= 14 && foldTop <= 18, 'home fold inherited stray top padding');
    check(bounds('#folia-source-name').top - bounds('#home-seam-fold').bottom === 8, 'source tabs did not follow original header gap');
    check(q('#routes [data-page="playlists"]').hidden && !q('[data-bravais-seam-action="refresh"]') &&
      q('.folia-home-menu #refresh'), 'refresh should only be in More, not as a standalone local tool');
    check(bounds('#routes').bottom < bounds('[data-page="all"]').top &&
      bounds('[data-page="all"]').bottom < bounds('[data-bravais-seam-action="directory"]').top &&
      bounds('[data-bravais-seam-action="directory"]').bottom < bounds('#search-button').top,
      'Folia sections, shortcut, refresh and dock were not laid out separately');
    check(Math.abs(bounds('#look').top - bounds('#search-button').top)<1,
      'bottom tools no longer share the original row');
    const tabPositions = [brand.offsetTop, local.offsetTop];
    check(brand.textContent === 'Mono' && local.textContent === '本地' && local.getAttribute('aria-pressed') === 'true',
      'fixed source tabs do not start on the local collection');
    liked = [{ id:4, track }];
    brand.click();
    await until(() => q('[aria-label="打开 Fixture Playlists"]') && q('[aria-label="打开 我喜欢"]') &&
      playlistSubscription && brand.getAttribute('aria-pressed') === 'true', 'Mono playlist source did not mount');
    check(q(directory).hidden && q(importer).hidden, 'local tools were shown on Mono playlists');
    check(tabPositions.every((value,index) => value === [brand.offsetTop,local.offsetTop][index]) &&
      brand.textContent === 'Mono' && local.textContent === '本地' && local.getAttribute('aria-pressed') === 'false',
      'source tabs moved or swapped labels');
    await until(() => [...frame.contentDocument.querySelectorAll('[data-collection-kind="favorites"] img')].some(img => img.naturalWidth),
      'favorites entry card did not load artwork from the first liked song');
    playlistTitle = 'Renamed Playlist';
    port.postMessage({ type:'mono.remote.event', session:'test-session', subscriptionId:playlistSubscription,
      sequence:++published, data:null });
    await until(() => q('[aria-label="打开 Renamed Playlist"]') && !q('[aria-label="打开 Fixture Playlists"]'),
      'Mono playlist rename did not refresh the wall');
    key('Home'); key('ArrowLeft');
    const playlistOrigin=collectionRailCenter(), playlistWorld=left.style.transform;
    check(playlistOrigin-field.clientWidth/2>55,'fixture did not move the playlist rail off center');
    q('[aria-label="打开 Renamed Playlist"]').click();
    await until(() => !q('#all-songs-panel').hidden && q('#collection-title').textContent === 'Renamed Playlist' &&
      q('#all-songs-total').textContent.includes('2') && !q('#seam[data-mono-seam-opening]'), 'playlist did not open its songs');
    check(Math.abs(collectionRailCenter()-playlistOrigin)<5,'opening playlist moved its rail to another location');
    q('#all-songs-list').click();
    const rows = [...frame.contentDocument.querySelectorAll('#all-songs-list-entries strong')];
    check(rows.length === 2 && rows[0].textContent === '38度6' && rows[1].textContent === 'Test Song',
      'playlist did not use persisted track order');
    const beforePlaylistPlay = calls.length;
    rows[0].closest('button').click();
    await until(() => calls.slice(beforePlaylistPlay).some(([name, value]) => name === 'play' && value.track.id === 92),
      'playlist track did not use Mono playback');
    q('#all-songs-list-close').click();
    q('#all-songs-back').click();
    await until(() => q('[aria-label="打开 Renamed Playlist"]') && !q('#seam[data-mono-seam-opening]'), 'playlist back did not return to its wall');
    check(Math.abs(collectionRailCenter()-playlistOrigin)<5 && left.style.transform===playlistWorld,'playlist back did not restore its wall position');
    liked = [{ id:4, track }];
    q('[data-page="favorites"]').click();
    await until(() => !q('#all-songs-panel').hidden && q('#collection-title').textContent === '我喜欢' &&
      q('[aria-label="展开 Test Song"]') && !q('#seam[data-mono-seam-opening]'), 'favorites did not use Mono favorite tracks');
    check(Math.abs(collectionRailCenter()-playlistOrigin)<5,'favorites did not open on the playlist rail position');
    await until(() => calls.some(([name]) => name === 'playlistUnsubscribe'), 'leaving playlists retained the event subscription');
    q('#all-songs-back').click();
    await until(() => q('[aria-label="打开 Renamed Playlist"]') && !q('#seam[data-mono-seam-opening]'), 'favorites back failed');
    check(Math.abs(collectionRailCenter()-playlistOrigin)<5 && left.style.transform===playlistWorld,'favorites back did not restore the playlist wall position');
    local.click();
    await until(() => q('[aria-label="打开 Music Folder"]') && local.getAttribute('aria-pressed') === 'true' &&
      brand.getAttribute('aria-pressed') === 'false' &&
      !q('#seam[data-mono-seam-opening]'), 'did not return to the local library');
    denseWall = true;
    q('[data-page="all"]').click();
    await until(() => !q('#all-songs-panel').hidden && q('#all-songs-total').textContent.includes('839') &&
      !q('#seam[data-mono-seam-opening]'), 'large collection did not open');
    const visiblePosters = () => {
      const bounds = field.getBoundingClientRect();
      return [...field.querySelectorAll('.poster')].filter(tile => {
        const r = tile.getBoundingClientRect();
        const width = Math.min(bounds.right, r.right) - Math.max(bounds.left, r.left);
        const height = Math.min(bounds.bottom, r.bottom) - Math.max(bounds.top, r.top);
        return width > 26 && height > 26;
      });
    };
    const denseLoaded = () => {
      const shown = visiblePosters();
      return shown.length > 12 && shown.every(tile => tile.querySelector('img')?.naturalWidth > 0);
    };
    await until(denseLoaded, 'some visible covers in the large collection stayed blank');
    for (let i = 0; i < 6; i++) { key('ArrowRight'); key('ArrowDown'); }
    await until(denseLoaded, 'some newly visible covers stayed blank after crossing the buffer');
    check(artPeak <= 4, 'dense wall exceeded the artwork request budget');
    const queueTrace = [], originalInfo = win.console.info;
    win.console.info = (label, entry, ...args) => {
      if (label === '[Folia startQueue]') queueTrace.push(entry);
      else originalInfo.call(win.console, label, entry, ...args);
    };
    rejectStartQueue = true;
    q('#all-songs-play').click();
    await until(() => capturedStartQueue && queueTrace.some(item => item.status === 'error'),
      'large Play All did not produce a send/error log');
    const send = queueTrace.find(item => item.status === 'send');
    const failure = queueTrace.find(item => item.status === 'error');
    const actualBytes = new TextEncoder().encode(JSON.stringify(capturedStartQueue)).byteLength;
    check(send.tracks === 839 && actualBytes > 65536 && send.likelyOverPageLimit &&
      Math.abs(send.messageBytesApprox - actualBytes) <= 6 && failure.stage === 'startQueue' &&
      !JSON.stringify(queueTrace).includes('D:/music/'), 'queue diagnostics have wrong byte count or expose track data');
    win.console.info = originalInfo;
    holdQueueReplacement = true;
    const first = visiblePosters().find(tile => tile.getAttribute('aria-label')?.includes('Dense Track'));
    check(first, 'no first track for asynchronous queue test');
    first.click();
    await until(() => first.classList.contains('is-expanded'), 'large queue test did not open first card');
    first.querySelector('[data-bravais-action="play"]').click();
    await until(() => pendingQueueReplacement, 'large queue replacement did not start');
    check(pendingQueueReplacement.params.params.tracks.length === 839, 'play did not send the whole collection');
    const beforeSecond = calls.length;
    const firstTrack = calls.filter(([name]) => name === 'play').at(-1)[1].track.id;
    const second = visiblePosters().find(tile => tile !== first &&
      tile.getAttribute('aria-label')?.includes('Dense Track') && tile.getAttribute('aria-label') !== first.getAttribute('aria-label'));
    check(second, 'no second track while queue replacement is blocked');
    second.click();
    await until(() => second.classList.contains('is-expanded'), 'second card did not open');
    second.querySelector('[data-bravais-action="play"]').click();
    await until(() => calls.slice(beforeSecond).some(([name,params]) => name === 'play' && params.track.id !== firstTrack),
      'background queue replacement blocked another song from playing');
    check(!calls.slice(beforeSecond).some(([name]) => name === 'replaceQueue'), 'queue replacements were not serialized');
    port.postMessage({code:6,message:'Test queue failed',data:null,requestId:pendingQueueReplacement.requestId});
    await until(() => calls.slice(beforeSecond).some(([name,params]) => name === 'replaceQueue' && params.tracks.length === 839),
      'a failed replacement blocked the latest queue sync');
    failFoliaPlay = true;
    publishPlayback(null, false);
    const target = visiblePosters().find(tile => tile.getAttribute('aria-label')?.includes('Dense Track'));
    check(target, 'no Folia card available for notification test');
    target.click();
    await until(() => target.querySelector('[data-bravais-action="play"]') && target.classList.contains('is-expanded'), 'notification test did not expand a song');
    await until(() => target.querySelector('[data-bravais-action="play"]')?.dataset.action === 'play',
      'playback failure test did not reset player state');
    target.querySelector('[data-bravais-action="play"]').click();
    await until(() => calls.some(([name, args]) => name === 'showNotification' && args.type === 'error' &&
      args.message.includes('Test playback failed')), 'Folia playback failure did not use notification service');
    const lookSelect=q('#light'), windowCount=q('#wall-windows');
    const switchLook = value => {
      lookSelect.value=value;
      lookSelect.dispatchEvent(new win.Event('change'));
    };
    switchLook('soft');
    check(q('[data-folia-look-flip]'), 'wall look change did not run a split-flap transition');
    await until(()=>wallConfig.value.wallLight==='soft' &&
      q('#wall-scroll .folia-wall-plate[data-bravais-plate-holes="3"] path[fill-rule="evenodd"]'),
      'partial mode did not open three structural windows per block');
    check(q('#wall-scroll .folia-wall-window').tabIndex===-1 &&
      win.getComputedStyle(q('#wall-scroll .folia-wall-window')).pointerEvents==='none','windows must never be interactive');
    windowCount.value='2';
    windowCount.dispatchEvent(new win.Event('change'));
    await until(()=>wallConfig.value.wallWindows===2 && q('#wall-scroll .folia-wall-plate[data-bravais-plate-holes="2"]'),
      'changing window count did not update the actual holes');
    switchLook('clear');
    await until(()=>wallConfig.value.wallLight==='clear' && !q('[data-folia-look-flip]') &&
      q('#wall-scroll .poster.is-see-through'),'clear mode did not keep ordinary titles');
    check(win.getComputedStyle(frame.contentDocument.documentElement).colorScheme === getComputedStyle(frame).colorScheme,
      'Folia canvas forced a scheme incompatible with the embedding surface');
    const clearTile = visiblePosters().find(tile=>tile.classList.contains('is-see-through'));
    check(clearTile && win.getComputedStyle(clearTile.querySelector('img')).display==='none' &&
      win.getComputedStyle(clearTile.querySelector('.copy')).display!=='none','clear mode should hide the cover, not the title');
    clearTile.click();
    await until(()=>q('#wall-scroll .poster.is-expanded:not(.is-see-through) img'),'expanded clear-mode card should retain cover');
    check(win.getComputedStyle(q('#wall-scroll .poster.is-expanded img')).display!=='none','expanded clear-mode cover is hidden');
    switchLook('solid');
    await until(()=>wallConfig.value.wallLight==='solid' && !q('[data-folia-look-flip]') &&
      !q('#wall-scroll .folia-wall-plate'),'solid mode did not remove clear-mode plates');
    function applyBravaisConfig(value) {
      wallConfig = { ...wallConfig, revision:wallConfig.revision+1, value:{...wallConfig.value,...value} };
      port.postMessage({ type:'mono.host.event', apiVersion:2, topic:'config.changed', sequence:++published, data:wallConfig });
    }
    applyBravaisConfig({seamClear:false,seamStyle:'white',backdropBlur:true});
    await until(()=>q('#scene').dataset.bravaisSeamStyle==='white' && !calls.some(([name,args])=>name==='homeBackdrop' && args.blur),
      'a material or hidden backdrop did not follow the native settings');
    check(win.getComputedStyle(q('#seam')).color==='rgb(20, 20, 20)', 'white print did not set the ink');
    applyBravaisConfig({seamClear:false,seamStyle:'hatch'});
    await until(()=>win.getComputedStyle(q('#seam')).backgroundImage.includes('repeating-linear-gradient'),'hatch preset was not drawn');
    applyBravaisConfig({seamClear:true,backdropLyrics:true,backdropBlur:true});
    await until(()=> calls.some(([name,args])=>name==='homeBackdrop' && args.blur && args.lyrics)
      && q('#scene').hasAttribute('data-folia-cutout'), 'transparent strip did not request the Mono backdrop effects');
    check(!q('.mono-wall-backdrop') && win.getComputedStyle(q('#scene')).backgroundColor==='rgba(0, 0, 0, 0)',
      'the plugin must not draw its own opaque backdrop');
    check(q('#scene').dataset.bravaisSeamStyle==='clear', 'transparent strip did not bypass the saved swatch');
    applyBravaisConfig({seamClear:false,backdropLyrics:false,backdropBlur:false});
    await until(()=>q('#scene').dataset.bravaisSeamStyle==='hatch' && calls.filter(([name])=>name==='homeBackdrop').at(-1)?.[1].blur===false,
      'closing transparency did not restore the remembered preset');
    applyBravaisConfig({seamDirection:'horizontal'});
    await until(()=>q('#scene').dataset.bravaisSeamAxis==='y' && !q('#seam[data-mono-seam-opening]') &&
      Math.abs(q('#seam').clientWidth-field.clientWidth)<3, 'horizontal strip did not split the wall into rows');
    check(Math.abs(new win.DOMMatrixReadOnly(win.getComputedStyle(q('#seam')).transform).b)<.01,
      'horizontal strip should not be a rotated vertical strip');
    applyBravaisConfig({seamDirection:'auto-reverse'});
    await until(()=>q('#scene').dataset.bravaisSeamAxis==='y','reverse auto did not pick rows for landscape');
    applyBravaisConfig({seamDirection:'auto'});
    await until(()=>q('#scene').dataset.bravaisSeamAxis==='x'&&!q('#seam[data-mono-seam-opening]'),
      'auto did not return to a vertical strip for landscape');
    document.body.dataset.result = 'pass';
  } catch (error) { document.body.dataset.result = error.message + " | " + q("#status")?.textContent + " | " + JSON.stringify([calls.slice(-15), errors, frame.contentDocument.querySelectorAll(".poster").length, q("#wall-scroll").clientWidth, q("#count").textContent]); }
  finally { void fetch('/result', { method: 'POST', body: document.body.dataset.result || 'No result' }); }
};
frame.src = '/ui/index.html';
</script>`;
new Script(template.slice(template.indexOf('<script>')+8,template.lastIndexOf('</script>')), { filename:'Folia browser fixture' });
const assets = new Map([['/', ['text/html', Buffer.from(template)]],
  ...await Promise.all([['index.html','text/html'],['main.js','text/javascript'],['style.css','text/css'],['album-wall.css','text/css'],['song-actions.css','text/css'],['artist-poster.css','text/css'],['folia-home.css','text/css'],['folia-transport.css','text/css'],['lattice-player.css','text/css'],['source-search.css','text/css'],['seam-axis.css','text/css'],
    ...['search.css','wall.css','bravais.css','bravaisCollection.css','bravaisHome.css','bravaisSeamLooks.css','bravaisTileKinds.css','bravaisPoster.css','bravaisAlbumPoster.css'].map(file => ['upstream/' + file, 'text/css'])].map(async ([file, mime]) =>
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
    ...(screenshot ? ['--remote-debugging-pipe','--hide-scrollbars'] : []),
    'http://127.0.0.1:' + server.address().port], { windowsHide: true, ...(screenshot ? {stdio:['ignore','pipe','pipe','pipe','pipe']} : {}) });
  let stderr = '';
  proc.stderr.on('data', bytes => { stderr += bytes; });
  const exited = new Promise((resolve, reject) => {
    proc.on('exit', code => reject(Error('Chrome exited: ' + code + ' ' + stderr)));
    proc.on('error', reject);
  });
  let timer;
  try {
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Browser verification timed out: ' + stderr)), Number(process.env.MONO_TEST_BROWSER_TIMEOUT) || 60000); });
    const received = await Promise.race([result, exited, timeout]);
    assert.equal(received, 'pass', 'Bravais mounted-page checks');
    if (screenshot) {
      let sequence = 0, buffer = '';
      const pending = new Map();
      proc.stdio[4].setEncoding('utf8');
      proc.stdio[4].on('data', data => {
        buffer += data;
        let end;
        while ((end = buffer.indexOf(String.fromCharCode(0))) !== -1) {
          const value = JSON.parse(buffer.slice(0, end));
          buffer = buffer.slice(end + 1);
          const listener = pending.get(value.id);
          if (listener) {
            pending.delete(value.id);
            if (value.error) listener.reject(Error(value.error.message)); else listener.resolve(value.result);
          }
        }
      });
      const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const id = ++sequence; pending.set(id, {resolve,reject});
        proc.stdio[3].write(JSON.stringify({id,method,params,sessionId}) + String.fromCharCode(0));
      });
      const {targetInfos} = await Promise.race([cdp('Target.getTargets'),timeout]);
      const target = targetInfos.find(value => value.type === 'page' && value.url.startsWith('http://127.0.0.1:'));
      assert.ok(target, 'preview tab did not open');
      const {sessionId} = await Promise.race([cdp('Target.attachToTarget',{targetId:target.targetId,flatten:true}),timeout]);
      const {data} = await Promise.race([cdp('Page.captureScreenshot',{format:'png'},sessionId),timeout]);
      await writeFile(screenshot, Buffer.from(data,'base64'));
    }
    console.log('PASS: Chrome / Mono API fixture: wall, click reflow, playback, albums, search and artwork budget' +
      (reduced ? ' (reduced motion)' : ''));
  } finally {
    clearTimeout(timer);
    if (!proc.killed && proc.exitCode === null) proc.kill();
  }
} finally { server.close(); }
