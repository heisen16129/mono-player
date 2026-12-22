// Adapts Folia 0.7.25 BravaisSeamSearch and SearchWorkspace to the Mono plugin host.
import { playSeamFlipOut, playSeamFlipIn, clearSeamFlipPhase } from './upstream/library/suites/bravais/bravaisSeamMotion.ts';
import { BRAVAIS_SEAM_HOME_WIDTH, BRAVAIS_SEAM_SPINE_WIDTH, BRAVAIS_SEAM_FULL_WIDTH } from './upstream/library/suites/bravais/bravaisConstants.ts';
import { seamRowHeight } from './wall-axis.js';
const sourceId = 'mono.music-source-host-service';
const historyId = 'mono.search-history-host-service';
const search = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></svg>';
const cross = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
const button = (cls, text, run) => {
  const node = el('button',cls,text);
  node.type = 'button';
  node.onclick = run;
  return node;
};
function asTrack(raw, source) {
  if (typeof raw?.id !== 'string' || !raw.id || (raw.providerId && raw.providerId !== source.id)) return null;
  const key = source.id + ':' + raw.id;
  let id = 0;
  for (let i = 0; i < key.length; i++) id = (31 * id + key.charCodeAt(i)) | 0;
  return { id:-Math.abs(id || 1), path:'plugin://'+source.id+'/'+encodeURIComponent(raw.id),
    title:raw.title || '未命名歌曲', artist:Array.isArray(raw.artist) ? raw.artist : [], album:raw.album,
    duration:raw.duration, artwork:raw.artwork, sourceProviderId:source.id,
    sourceId:raw.id, sourceName:raw.providerName || source.name, sourceRaw:raw.sourceRaw };
}
function coverUrl(candidate) {
  if (typeof candidate !== 'string' || !candidate) return null;
  try { const url = new URL(candidate); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}
const minutes = value => {
  if (!Number.isFinite(value) || value < 0) return '';
  return Math.floor(value/60)+':'+String(Math.floor(value)%60).padStart(2,'0');
};
export function createSourceSearch({ seam, anchor, acquire, play, append, change, report }) {
  const panel = el('section','bravais-seam-search');
  panel.id = 'folia-source-search';
  panel.hidden = true;
  panel.innerHTML = '<div class="bravais-seam-crumbs"><span class="bravais-seam-crumb-trail"><button type="button" data-close-seam class="folia-search-crumb">书库</button><i aria-hidden="true">›</i><span>搜索</span></span><button type="button" data-close-seam class="bravais-seam-level">关闭搜索</button></div>'+
    '<div class="bravais-search-form" role="search">'+search+'<input type="search" aria-label="搜索在线平台" placeholder="搜索在线平台" autocomplete="off" spellcheck="false" maxlength="150">'+
    '<button type="button" data-close-seam class="bravais-seam-icon" aria-label="关闭搜索">'+cross+'</button></div>'+
    '<p class="bravais-search-hint">联网搜索歌曲，可输入歌手或专辑名。结果在搜索页里打开，不会收窄当前这面墙。</p><span class="bravais-form-buttons"><button type="button" data-submit class="bravais-chrome-button is-primary">'+search+'搜索</button></span>'+
    '<div class="folia-search-history" hidden><div class="folia-history-head"><span>搜索历史</span><button type="button" data-history-clear title="清空 Mono 共用搜索历史">清空</button></div><div data-history-list></div></div>';
  seam.append(panel);
  const home = seam.querySelector("#seam-content");
  const seamInput = panel.querySelector('input'), historyBox = panel.querySelector('.folia-search-history');
  const historyList = panel.querySelector('[data-history-list]');

  const workspace = el('dialog','search-workspace folia-search-workspace');
  workspace.id = 'folia-search-workspace';
  workspace.setAttribute('aria-label','在线搜索');
  workspace.innerHTML = '<div class="search-composition" data-search-kind="song" aria-hidden="true"><div class="search-composition-stage">'+
    ['slab','disc','dot','bar','line is-first','line is-second','hatch','dots','word'].map(cls=>'<div class="search-figure is-'+cls+'"><i></i></div>').join('')+
    '</div></div><header><div class="folia-workspace-query"><div class="search-field" role="search"><span class="search-field-mark" aria-hidden="true"></span>'+
    '<input type="search" aria-label="搜索单曲" placeholder="搜索单曲" maxlength="150" autocomplete="off" spellcheck="false"><button type="button" data-submit class="folia-online-submit" aria-label="搜索">'+search+'</button></div>'+
    '<button type="button" class="search-close" aria-label="返回书库">'+cross+'</button></div>'+
    '<div class="search-sources" role="group" aria-label="音源"></div><div class="search-kinds"><span class="search-kind is-active"><i class="search-kind-mark"></i><span class="search-kind-number">01</span><span class="search-kind-label">单曲</span></span></div>'+
    '<div class="search-meta"><span data-source-name></span><span data-result-count></span></div></header>'+
    '<div class="search-plane" tabindex="0" aria-label="搜索结果"><p class="folia-search-status" role="status"></p><div class="folia-search-results"></div>'+
    '<button type="button" class="folia-search-more" hidden>加载更多</button></div>';
  document.body.append(workspace);
  const queryInput = workspace.querySelector('input'), tabs = workspace.querySelector('.search-sources');
  const status = workspace.querySelector('.folia-search-status'), results = workspace.querySelector('.folia-search-results');
  const more = workspace.querySelector('.folia-search-more'), word = workspace.querySelector('.is-word i');
  const mark = workspace.querySelector('.search-field-mark'), plane = workspace.querySelector('.search-plane');
  let open = false, showing = false, flip, disposed = false, sourceRequest, historyRequest, searchCall, historyWork = Promise.resolve();
  let sources = [], selected, query = '', cursor, rendered = new Set(), busy = false;
  function service(id) {
    const isSource = id === sourceId;
    const old = isSource ? sourceRequest : historyRequest;
    if (old) return old;
    const pending = Promise.resolve().then(() => acquire(id)).catch(err => {
      if (isSource) sourceRequest = null; else historyRequest = null;
      throw err;
    });
    if (isSource) sourceRequest = pending; else historyRequest = pending;
    return pending;
  }
  function history(action, keyword = null) {
    historyWork = historyWork.catch(()=>{}).then(async () => {
      if (disposed) return;
      const handle = await service(historyId);
      const entries = await handle.call('updateSearchHistory',{action,limit:20,keyword});
      if (disposed) return;
      historyList.replaceChildren();
      for (const item of Array.isArray(entries) ? entries : []) {
        if (typeof item !== 'string' || !item.trim()) continue;
        const row = el('div','folia-history-row');
        row.append(button('folia-history-key',item,() => submit(item)),button('folia-history-remove','×',() => history('remove',item)));
        row.lastElementChild.setAttribute('aria-label','移除搜索记录：'+item);
        historyList.append(row);
      }
      historyBox.hidden = !historyList.childElementCount;
    }).catch(err => { if (!disposed && action !== 'list') report(err,'更新搜索历史失败'); });
  }
  historyBox.querySelector('[data-history-clear]').onclick = () => history('clear');
  function setContent(value) {
    showing = value;
    panel.hidden = !value;
    panel.inert = !value;
    home.toggleAttribute('data-hidden-by-search',value);
    home.inert = value;
    if (!value) panel.style.removeProperty('opacity');
  }
  function cancelFlip() {
    if (!flip) return;
    const { body, motion } = flip;
    flip = undefined;
    motion.cancel();
    clearSeamFlipPhase(body);
    body.removeAttribute('data-folia-search-motion');
    body.style.removeProperty('--folia-search-layout-width');
    body.style.removeProperty('opacity');
  }
  function layoutWidth(viewExtent, row) {
    if (row) return Math.min(viewExtent,seamRowHeight(showing ? 'search' : null));
    return showing ? Math.min(viewExtent,BRAVAIS_SEAM_FULL_WIDTH) :
      viewExtent < 650 ? BRAVAIS_SEAM_SPINE_WIDTH : BRAVAIS_SEAM_HOME_WIDTH;
  }
  function place(body, viewExtent, seamWidth, reduced, row = seam.dataset.bravaisSeamAxis === 'y') {
    const width = layoutWidth(viewExtent,row);
    body.style.setProperty('--folia-search-layout-width',width+'px');
    body.style.opacity = String(reduced ? 1 : Math.max(0,Math.min(1,(seamWidth/width-.35)/.65)));
  }
  function setOpen(value, focus = false, immediate = false) {
    if (disposed || (!immediate && (open === value || flip?.out))) return;
    cancelFlip();
    open = value;
    anchor.setAttribute('aria-expanded',String(open));
    change(open);
    if (immediate || showing === open) { setContent(open); return; }
    if (open) { seamInput.value = ''; history('list'); }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const old = showing ? panel : home;
    old.inert = true;
    old.setAttribute('data-folia-search-motion','');
    const row = seam.dataset.bravaisSeamAxis === 'y';
    place(old,row ? innerHeight : innerWidth,row ? seam.clientHeight : seam.clientWidth,reduced,row);
    const out = flip = { body:old, out:true, reduced, motion:playSeamFlipOut(old,row?'x':'y',reduced) };
    out.motion.finished.then(() => {
      if (flip !== out || disposed) return;
      cancelFlip();
      setContent(open);
      const body = showing ? panel : home;
      body.setAttribute('data-folia-search-motion','');
      const row = seam.dataset.bravaisSeamAxis === 'y';
      place(body,row ? innerHeight : innerWidth,row ? seam.clientHeight : seam.clientWidth,reduced,row);
      const incoming = flip = { body, reduced, motion:playSeamFlipIn(body,row?'x':'y',reduced) };
      if (showing) seamInput.focus({preventScroll:true});
      else if (focus && anchor.isConnected && anchor.offsetWidth) anchor.focus({preventScroll:true});
      incoming.motion.finished.then(() => { if (flip === incoming) { cancelFlip(); change(open); } },() => {});
    },() => {});
  }
  function paintTabs() {
    tabs.replaceChildren();
    for (const [index, provider] of sources.entries()) {
      const node = button('search-source'+(provider === selected ? ' is-active' : ''),provider.name,() => {
        if (selected === provider) return;
        selected = provider; paintTabs(); void runSearch(false);
      });
      node.setAttribute('aria-pressed',String(provider === selected));
      if (provider === selected) {
        node.append(el('i','search-source-mark'));
        workspace.querySelector('.search-composition-stage').style.setProperty('--search-stage-turn', (index % 11)*7+'deg');
      }
      tabs.append(node);
    }
    workspace.querySelector('[data-source-name]').textContent = selected?.name || '';
  }
  function addResult(track) {
    if (rendered.has(track.path)) return;
    rendered.add(track.path);
    const row = el('div','search-row folia-online-row');
    row.append(el('span','search-row-index',String(rendered.size).padStart(2,'0')));
    const cover = el('span','search-row-cover');
    const url = coverUrl(track.artwork);
    if (url) {
      const img = el('img','');
      img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      img.onerror = () => img.remove();
      img.src = url; cover.append(img);
    }
    const playCover = button('search-row-play','▶',() => play(track));
    playCover.setAttribute('aria-label','播放 '+track.title);
    cover.append(playCover); row.append(cover);
    const copy = el('div','folia-online-copy');
    const title = button('folia-online-title',track.title,() => play(track));
    copy.append(title,el('div','folia-online-subtitle',[track.artist.join(' / '),track.album].filter(Boolean).join(' / ')));
    row.append(copy,el('span','folia-online-duration',minutes(track.duration)));
    const add = button('search-row-action','+',async () => {
      add.disabled = true;
      try { await append(track); }
      catch(err) { report(err,'加入播放队列失败'); }
      finally { add.disabled = false; }
    });
    add.title = '加入播放队列'; add.setAttribute('aria-label','加入播放队列');
    row.append(add); results.append(row);
  }
  async function runSearch(next) {
    if (disposed || !workspace.open || !query || (next && (busy || !cursor))) return;
    searchCall?.abort();
    const controller = searchCall = new AbortController();
    const mine = () => !disposed && workspace.open && searchCall === controller && !controller.signal.aborted;
    const options = {signal:controller.signal,timeoutMs:30000};
    if (!next) {
      cursor = null; rendered.clear(); results.replaceChildren(); plane.scrollTop = 0;
      word.textContent = query;
      workspace.querySelector('[data-result-count]').textContent = '';
    }
    busy = true; more.hidden = true; status.textContent = next ? '正在加载更多…' : '正在搜索…';
    mark.classList.add('is-busy');
    try {
      const handle = await service(sourceId);
      if (!mine()) return;
      if (!next && !selected) {
        const found = await handle.call('listSources',{capability:'music'},options);
        if (!mine()) return;
        sources = (Array.isArray(found) ? found : []).filter(item => item?.enabled === true && typeof item.id === 'string' && item.id);
        selected = sources[0]; paintTabs();
      }
      if (!selected) { status.textContent = '没有可用音源，请在 Mono 插件管理中启用音源。'; return; }
      const raw = await handle.call('search',{capability:'music',sourceId:selected.id,keyword:query,limit:30,...(next ? {cursor} : {})},options);
      if (!mine()) return;
      const page = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!Array.isArray(page?.tracks)) throw Error('音源返回的结果格式不正确');
      for (const item of page.tracks) { const track = asTrack(item,selected); if (track) addResult(track); }
      const previousCursor = cursor;
      cursor = typeof page.nextCursor === 'string' && page.nextCursor && page.nextCursor !== previousCursor ? page.nextCursor : null;
      status.textContent = rendered.size ? '' : '没有找到匹配的歌曲';
      workspace.querySelector('[data-result-count]').textContent = rendered.size ? rendered.size+(cursor ? '+ 首' : ' 首') : '';
    } catch (err) {
      if (!mine()) return;
      status.textContent = '搜索失败：'+(err?.message || '音源暂不可用');
    } finally {
      if (mine()) {
        busy = false; more.hidden = !cursor;
        mark.classList.remove('is-busy');
      }
    }
  }
  function submit(input) {
    const keyword = input.trim();
    if (!keyword || disposed) return;
    query = keyword; queryInput.value = query;
    if (!workspace.open) {
      sources = []; selected = null; paintTabs();
      setOpen(false,false,true); workspace.showModal();
    }
    history('record',keyword); void runSearch(false);
  }
  for (const [root,input] of [[panel,seamInput],[workspace,queryInput]]) {
    root.querySelector('[data-submit]').onclick = () => submit(input.value);
    input.addEventListener('keydown',event => {
      if (event.isComposing || event.keyCode === 229 || event.key !== 'Enter') return;
      event.preventDefault(); event.stopPropagation(); submit(input.value);
    });
  }
  for (const node of panel.querySelectorAll('[data-close-seam]')) node.onclick = () => setOpen(false,true);
  panel.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault(); event.stopPropagation(); setOpen(false,true);
  });
  workspace.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault(); event.stopPropagation(); workspace.close();
  });
  workspace.addEventListener('close',() => {
    if (workspace.open) return;
    searchCall?.abort(); busy = false; cursor = null;
    if (!disposed && anchor.isConnected && anchor.offsetWidth) anchor.focus({preventScroll:true});
  });
  workspace.querySelector('.search-close').onclick = () => workspace.close();
  more.onclick = () => void runSearch(true);
  anchor.onclick = () => setOpen(!open,true);
  anchor.setAttribute('aria-controls',panel.id);
  anchor.setAttribute('aria-expanded','false');
  return {get open() { return open; }, show:() => setOpen(true), close:() => {
      if (open || showing || flip) setOpen(false,false,true);
    },
    paint(viewWidth,seamWidth,viewHeight = innerHeight) {
      if (!flip) return false;
      const row = seam.dataset.bravaisSeamAxis === 'y';
      place(flip.body,row ? viewHeight : viewWidth,seamWidth,flip.reduced,row);
      return true;
    },
    dispose(){ disposed = true; cancelFlip(); searchCall?.abort(); workspace.remove(); panel.remove(); }};
}
