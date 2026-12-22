
const strokes = {
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor"/>',
  pause: '<path d="M7 5h3v14H7zm7 0h3v14h-3z" fill="currentColor"/>',
  enter: '<path d="M7 17 17 7M7 7h10v10"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z"/>',
  list: '<path d="M4 6h14M4 11h14M4 16h9m6-2v6m-3-3h6"/>',
  prev: '<path d="M6 5v14m13 0-11-7 11-7z"/>',
  next: '<path d="M18 5v14M5 5l11 7-11 7z"/>',
  repeat: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
  shuffle: '<path d="M3 6h3c4 0 6 12 10 12h5m-3-3 3 3-3 3M3 18h3c1.5 0 2.7-2 4-4m3-5c1-2 2-3 3-3h5m-3-3 3 3-3 3"/>',
  order: '<path d="M4 6h16M4 12h12M4 18h12m1-3 3 3-3 3"/>',
  once: '<path d="M4 5v14l12-7zM20 5v14"/>',
  repeatOne: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3m8-7 2-2v6"/>',
  heart: '<path d="M20.8 8a4.5 4.5 0 0 0-8.8-1.2A4.5 4.5 0 0 0 3.2 8c0 4 4.5 7.8 8.8 11 4.3-3.2 8.8-7 8.8-11Z"/>',
};
export const latticeGlyph = key => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+strokes[key]+'</svg>';
const time = seconds => String(Math.floor(seconds / 60)).padStart(2,'0')+':'+String(Math.floor(seconds % 60)).padStart(2,'0');
const setLabel = (element, label) => { element.title = label; element.setAttribute('aria-label', label); };

export function resolveLyricSize(height) {
  // Upstream's fixed lyric budget: three active rows, two scaled neighbors, spacing and padding.
  return Math.max(24, Math.min(64, Math.floor(height / (1.18*(3+2*.72)+.49*2+1.2))));
}

export function createLatticePlayer({previous, next, canPrevious, canNext, modeAction, onSeek, openPlayer, canOpenPlayer, favoriteAction, playlistAction, loadLyrics}) {
  let clock = {position:0,duration:0,playing:false}, shown, lyricPath, lyricLines = [], lyricStamp = 0;
  function readLyrics(path, card) {
    if (path === lyricPath || !path) return;
    lyricPath = path; lyricLines = [];
    const stamp = ++lyricStamp;
    void Promise.resolve().then(() => loadLyrics(card)).then(lines => {
      if (stamp !== lyricStamp) return;
      lyricLines = Array.isArray(lines) ? lines.filter(l => Number.isFinite(l.time) && typeof l.text === 'string' && l.text.trim()).sort((a,b)=>a.time-b.time) : [];
      shown?.paint();
    }).catch(() => {});
  }
  function mount(tile, card, play) {
    const upper = document.createElement('div');
    upper.className = 'mono-lattice-actions'; upper.hidden = true;
    upper.innerHTML = '<button type="button" class="mono-lattice-playlist" aria-label="加入歌单" title="加入歌单">'+latticeGlyph('star')+'</button>';
    const lyric = document.createElement('div');
    lyric.className = 'mono-lattice-lyrics'; lyric.hidden = true;
    lyric.innerHTML = '<div class="mono-lattice-lyric-lines"><span dir="auto"></span><span dir="auto"></span><strong dir="auto"></strong><span dir="auto"></span><span dir="auto"></span></div>';
    const words = [...lyric.firstElementChild.children];
    const controls = document.createElement('div');
    controls.className = 'lattice-poster-controls mono-lattice-controls'; controls.hidden = true;
    controls.innerHTML = '<div class="lattice-chrome"><div class="lattice-chrome-transport"><button class="mono-lattice-play" type="button" aria-label="播放">'+latticeGlyph('play')+'</button><output></output><button class="mono-lattice-open-player" type="button" aria-label="打开 Mono 歌词页" title="打开 Mono 歌词页">'+latticeGlyph('enter')+'</button></div><div class="mono-lattice-progress"><input type="range" min="0" max="1" step="0.1" value="0" aria-label="播放进度"></div></div>';
    const save = upper.querySelector('.mono-lattice-playlist');
    const start = controls.querySelector('.mono-lattice-play'), arrow = controls.querySelector('.mono-lattice-open-player');
    const progress = controls.querySelector('input'), currentTime = controls.querySelector('output');
    const chrome = controls.querySelector('.lattice-chrome');
    const details = document.createElement('div'); details.className = 'lattice-chrome-details';
    const actions = document.createElement('div'); actions.className = 'lattice-chrome-actions';
    actions.innerHTML = ['prev','repeat','heart','next'].map(icon=>'<button type="button">'+latticeGlyph(icon)+'</button>').join('');
    const [prevButton, modeButton, likeButton, nextButton] = actions.children;
    likeButton.classList.add('mono-lattice-like'); modeButton.classList.add('mono-lattice-mode');
    setLabel(prevButton, '上一首'); setLabel(nextButton, '下一首');
    prevButton.onclick = previous ?? null; nextButton.onclick = next ?? null;
    details.append(actions); start.after(details);
    let keyboard = false, hovering = false, touch = false, pointerType = '';
    const disclose = () => {
      const revealed = expanded && (keyboard || hovering || touch);
      chrome.classList.toggle('is-revealed', revealed);
      details.inert = !revealed; details.setAttribute('aria-hidden', String(!revealed));
    };
    tile.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') { hovering=true; disclose(); } });
    tile.addEventListener('pointerleave', () => { hovering=false; disclose(); });
    tile.addEventListener('pointerdown', e => {
      pointerType=e.pointerType;
      if (controls.contains(e.target)) return;
      keyboard=false; disclose();
    }, true);
    tile.addEventListener('click', () => { if (expanded && pointerType === 'touch') { touch=!touch; disclose(); } });
    tile.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) { keyboard=true; disclose(); } });
    tile.addEventListener('focusout', e => { if (!tile.contains(e.relatedTarget)) { keyboard=false; disclose(); } });
    let current = false, expanded = false, previousIcon, lyricIndex, renderedLines;
    const paint = () => {
      if (!expanded || !tile.isConnected) return;
      const currentCard = current && card.raw?.path === lyricPath;
      const lines = currentCard ? lyricLines : [];
      const hasLyrics = lines.length > 0;
      tile.classList.toggle('has-live-lyrics', hasLyrics);
      lyric.hidden = !hasLyrics;
      if (hasLyrics) {
        let l=0, r=lines.length;
        while(l<r){const m=(l+r)>>>1;if(lines[m].time<=clock.position)l=m+1;else r=m;}
        const i=l-1;
        if (i !== lyricIndex || lines !== renderedLines) {
          lyricIndex=i;renderedLines=lines;
          words.forEach((word,j)=>{word.textContent=lines[i+j-2]?.text || '';});
        }
      }
      const duration = current ? clock.duration || card.raw?.duration || 0 : card.raw?.duration || 0;
      const position = current ? Math.min(clock.position,duration) : 0;
      const icon = current && clock.playing ? 'pause' : 'play';
      if (icon !== previousIcon) {
        previousIcon=icon;start.innerHTML=latticeGlyph(icon);setLabel(start,icon==='pause'?'暂停':'播放');
      }
      progress.disabled = !current || !duration;
      progress.max = String(duration || 1);
      if (document.activeElement !== progress) progress.value = String(position);
      progress.style.setProperty('--lattice-played', (duration ? position*100/duration : 0)+'%');
      currentTime.textContent=time(position)+' / '+time(duration);
    };
    for (const group of [controls, upper]) group.addEventListener('click',event=>event.stopPropagation());
    start.onclick=play; arrow.onclick=()=>{ if (expanded && current && canOpenPlayer()) void openPlayer(); };
    progress.oninput=()=>progress.style.setProperty('--lattice-played',(Number(progress.value)*100/Number(progress.max))+'%');
    progress.onchange=()=>onSeek(Number(progress.value));
    tile.append(lyric, controls, upper);
    const handle = {paint, reloadLyrics() {
      if (expanded && current && tile.isConnected) readLyrics(card.raw?.path, card);
    }, update(selected, playingTile, index, targetHeight) {
      expanded=selected; current=playingTile;
      const badge = tile.querySelector('.lattice-poster-badge');
      const label=playingTile?'正在播放 · '+(index+1):String(index+1).padStart(2,'0');
      if (badge.textContent!==label) badge.textContent=label;
      badge.classList.toggle('is-current',playingTile);
      controls.hidden=!selected;upper.hidden=!selected;
      if (!selected) touch=false;
      disclose();
      if (!selected) {
        lyric.hidden=true;tile.classList.remove('has-live-lyrics');
        if(shown===handle)shown=undefined;
        return;
      }
      shown=handle;
      arrow.hidden=!current || !canOpenPlayer();
      // Reserve the final 6x6 poster box before its CSS expansion begins.
      if (Number.isFinite(targetHeight) && targetHeight > 0) {
        const margins = matchMedia('(max-width:640px)').matches ? 324 : 238;
        lyric.style.setProperty('--lattice-lyric-size',resolveLyricSize(targetHeight-margins)+'px');
      }
      const saveAction=playlistAction(card,save), like=favoriteAction(card);
      save.hidden=!saveAction;
      save.onclick=saveAction || null;
      const mode=modeAction?.();
      prevButton.disabled=!current || !canPrevious?.(); nextButton.disabled=!current || !canNext?.();
      modeButton.hidden=!mode; modeButton.disabled=!current || !mode?.mode || Boolean(mode?.busy); modeButton.onclick=mode?.run ?? null;
      const modeIcons={order:'order',repeat:'repeat',fixed:'repeatOne',once:'once',shuffle:'shuffle'};
      const modes={order:'顺序播放',repeat:'循环播放',fixed:'单曲循环',once:'单次播放',shuffle:'随机播放'};
      const confirmed = mode?.mode || '';
      if (modeButton.dataset.mode !== confirmed) {
        modeButton.dataset.mode=confirmed; modeButton.innerHTML=latticeGlyph(modeIcons[confirmed] || 'repeat');
        setLabel(modeButton, confirmed ? modes[confirmed]+'（点击切换）' : '切换播放模式');
      }
      modeButton.classList.toggle('is-active', Boolean(confirmed && confirmed !== 'order'));
      likeButton.hidden=!like; likeButton.disabled=!current || Boolean(like?.busy); likeButton.onclick=like?.run ?? null;
      likeButton.classList.toggle('is-liked', Boolean(like?.selected));
      likeButton.setAttribute('aria-pressed', String(Boolean(like?.selected)));
      setLabel(likeButton, like?.selected ? '从喜欢中移除' : '添加到喜欢');
      if (current) readLyrics(card.raw?.path,card);
      paint();
    }};
    return handle;
  }
  return {
    mount,
    invalidateLyrics() { lyricStamp++; lyricPath = undefined; lyricLines = []; shown?.reloadLyrics(); },
    paintClock(value){clock=value;shown?.paint();},
  };
}
