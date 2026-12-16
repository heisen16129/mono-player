
const strokes = {
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor"/>',
  pause: '<path d="M7 5h3v14H7zm7 0h3v14h-3z" fill="currentColor"/>',
  enter: '<path d="M7 17 17 7M7 7h10v10"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z"/>',
  link: '<path d="M13 5h6v6m0-6-8 8m-2-7H5v13h13v-4"/>',
};
export const latticeGlyph = key => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+strokes[key]+'</svg>';
const time = seconds => Math.floor(seconds / 60)+':'+String(Math.floor(seconds % 60)).padStart(2,'0');
const setLabel = (element, label) => { element.title = label; element.setAttribute('aria-label', label); };

export function createLatticePlayer({onSeek, openPlayer, canOpenPlayer, favoriteAction, playlistAction, loadLyrics}) {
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
    upper.innerHTML = '<button type="button" aria-label="打开 Mono 歌词页" title="打开 Mono 歌词页">'+latticeGlyph('link')+'</button><button type="button" aria-label="加入歌单">'+latticeGlyph('star')+'</button>';
    const lyric = document.createElement('div');
    lyric.className = 'mono-lattice-lyrics'; lyric.hidden = true;
    lyric.innerHTML = '<span></span><strong></strong><span></span>';
    const words = [...lyric.children];
    const controls = document.createElement('div');
    controls.className = 'lattice-poster-controls mono-lattice-controls'; controls.hidden = true;
    controls.innerHTML = '<div class="lattice-chrome"><div class="lattice-chrome-transport"><button class="mono-lattice-play" type="button" aria-label="播放">'+latticeGlyph('play')+'</button><output></output><button class="mono-lattice-open-player" type="button" aria-label="打开 Mono 歌词页" title="打开 Mono 歌词页">'+latticeGlyph('enter')+'</button></div><div class="mono-lattice-progress"><input type="range" min="0" max="1" step="0.1" value="0" aria-label="播放进度"></div></div>';
    const [quickOpen, save] = upper.querySelectorAll('button');
    const start = controls.querySelector('.mono-lattice-play'), arrow = controls.querySelector('.mono-lattice-open-player');
    const progress = controls.querySelector('input'), currentTime = controls.querySelector('output');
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
          words.forEach((word,j)=>{word.textContent=lines[i+j-1]?.text || '';});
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
    start.onclick=play; arrow.onclick=quickOpen.onclick=()=>{ if (expanded && current && canOpenPlayer()) void openPlayer(); };
    progress.oninput=()=>progress.style.setProperty('--lattice-played',(Number(progress.value)*100/Number(progress.max))+'%');
    progress.onchange=()=>onSeek(Number(progress.value));
    tile.append(lyric, controls, upper);
    const handle = {paint, update(selected, playingTile, index) {
      expanded=selected; current=playingTile;
      const badge = tile.querySelector('.lattice-poster-badge');
      const label=playingTile?'正在播放 · '+(index+1):String(index+1).padStart(2,'0');
      if (badge.textContent!==label) badge.textContent=label;
      badge.classList.toggle('is-current',playingTile);
      controls.hidden=!selected;upper.hidden=!selected;
      if (!selected) {
        lyric.hidden=true;tile.classList.remove('has-live-lyrics');
        if(shown===handle)shown=undefined;
        return;
      }
      shown=handle;
      arrow.hidden=quickOpen.hidden=!current || !canOpenPlayer();
      const saveAction=playlistAction(card,save), like=favoriteAction(card);
      save.hidden=!saveAction;
      save.onclick=saveAction || null;
      save.classList.toggle('is-liked',Boolean(like?.selected));
      if (current) readLyrics(card.raw?.path,card);
      paint();
    }};
    return handle;
  }
  return {mount,paintClock(value){clock=value;shown?.paint();}};
}
