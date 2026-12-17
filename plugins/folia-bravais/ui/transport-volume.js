// Folia volume surface. Drag locally, commit once through Mono's audio output service.
const glyph = {
  loud: 'M11 5 6 9H3v6h3l5 4zm4.5 3a6 6 0 0 1 0 8m2.8-11a10 10 0 0 1 0 14',
  quiet: 'M11 5 6 9H3v6h3l5 4zm4.5 3a6 6 0 0 1 0 8',
  mute: 'M11 5 6 9H3v6h3l5 4zm5 4 6 6m0-6-6 6',
};
export function createTransportVolume({ report }) {
  let service, state, active, revision = 0;
  function observe(value) {
    if (!Number.isFinite(value?.volume)) return;
    revision++;
    state = { volume:Math.min(1,Math.max(0,value.volume)), muted:Boolean(value.isMuted) };
    active?.paint();
  }
  function open(anchor) {
    if (!service || active) return;
    const output = service;
    const dialog = document.createElement('dialog');
    dialog.className = 'folia-volume-popup';
    dialog.setAttribute('aria-labelledby','folia-volume-caption');
    const icon = (path, size = 18) => '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
    const closeIcon = icon('m6 6 12 12M18 6 6 18',16);
    const capsule = anchor?.closest('.folia-player-capsule');
    const bounds = capsule?.getBoundingClientRect();
    if (bounds?.width > 0 && bounds.height > 0) {
      const w = Math.min(672, innerWidth - 32);
      const left = Math.max(0,bounds.left-(innerWidth-w)/2);
      const right = Math.max(0,w-left-bounds.width);
      dialog.style.setProperty('--volume-gap', Math.max(0, innerHeight-bounds.bottom)+'px');
      dialog.style.setProperty('--volume-from', 'inset(calc(100% - '+bounds.height+'px) '+right+'px 0px '+left+'px round '+bounds.height/2+'px)');
    }
    dialog.innerHTML = '<div class="folia-volume-shortcuts"><button type="button" data-track="previous">'+
      icon('M19 20 8 12l11-8zM5 19V5',15)+'<span>上一首</span></button><button type="button" data-track="next">'+
      icon('m5 4 11 8-11 8zM19 5v14',15)+'<span>下一首</span></button></div>'+
      '<section class="folia-volume-frame"><div class="folia-volume-body"><div class="folia-volume-controls">'+
      '<div class="folia-volume-reading"><button type="button" data-mute aria-label="静音"></button>'+
      '<div><h2 id="folia-volume-caption">播放音量</h2><span data-volume-status role="status">正在读取音量…</span></div>'+
      '<output aria-hidden="true"></output></div><input type="range" min="0" max="100" step="1" aria-label="音量">'+
      '</div></div><footer class="folia-volume-footer">'+icon('M21 21l-4.4-4.4M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z')+
      '<span class="folia-volume-chip">音量条<button type="button" data-clear aria-label="清空音量输入">'+icon('m6 6 12 12M18 6 6 18',12)+'</button></span>'+
      '<input type="number" min="0" max="100" step="1" inputmode="numeric" aria-label="输入音量百分比" autofocus>'+
      '<button type="button" data-help aria-label="音量调节说明" aria-pressed="false">'+icon('M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.3-3 4m.1 3h.01',17)+'</button>'+
      '<button type="button" data-close aria-label="关闭">'+closeIcon+'</button></footer></section>';
    const slider = dialog.querySelector('input[type=range]'), percent = dialog.querySelector('output');
    const field = dialog.querySelector('input[type=number]');
    const help = dialog.querySelector('[data-help]');
    const mute = dialog.querySelector('[data-mute]'), status = dialog.querySelector('[data-volume-status]');
    for (const button of dialog.querySelectorAll('[data-track]')) {
      const target = capsule?.querySelector('#'+button.dataset.track);
      button.disabled = !target || target.disabled;
      button.onclick = () => target?.click();
    }
    let preview, typing = false, writing = false, showHelp = false;
    const current = active = { paint, close: () => dialog.close() };
    function paint() {
      const level = preview ?? (state && Math.round(state.volume*100));
      if (level != null) slider.value = level;
      if (!typing) field.value = level ?? '';
      percent.textContent = level == null ? '—' : level+'%';
      slider.disabled = writing || !state || !output.descriptor.methods.setVolume;
      field.disabled = slider.disabled;
      mute.disabled = writing || !state || !output.descriptor.methods.setMuted;
      mute.setAttribute('aria-label', state?.muted ? '取消静音' : '静音');
      mute.setAttribute('aria-pressed', String(Boolean(state?.muted)));
      mute.innerHTML = icon(state?.muted || level === 0 ? glyph.mute : level < 50 ? glyph.quiet : glyph.loud,22);
      status.textContent = showHelp ? '输入 0–100 后按 Enter 应用，按 Esc 关闭' :
        state?.muted ? '已静音，点击图标取消静音' :
        state ? '拖动音量条，或输入数字；点击图标静音' : status.textContent;
    }
    async function refresh() {
      const before = revision;
      const value = await output.call('getState',{});
      if (service === output && before === revision) observe(value);
    }
    async function write(method, parameters) {
      if (writing || !dialog.open || !state || service !== output) return;
      writing = true; paint();
      const before = revision;
      try {
        await output.call(method,parameters);
        if (active === current && before === revision) await refresh();
      } catch (error) { if (active === current) report(error); }
      finally { writing = false; typing = false; preview = undefined; if (active === current) paint(); }
    }
    const readPercent = () => field.value !== '' && field.validity.valid ? Number(field.value) : undefined;
    slider.oninput = () => { typing = false; preview = Number(slider.value); paint(); };
    slider.onchange = () => void write('setVolume',{volume:Number(slider.value)/100});
    field.oninput = () => { typing = true; preview = readPercent(); paint(); };
    field.onkeydown = event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      const value = readPercent();
      if (value !== undefined) void write('setVolume',{volume:value/100});
      else field.reportValidity();
    };
    field.required = true;
    dialog.querySelector('[data-clear]').onclick = () => { field.value = ''; field.oninput(); field.focus(); };
    help.onclick = () => { showHelp = !showHelp; help.setAttribute('aria-pressed',String(showHelp)); paint(); };
    mute.onclick = () => void write('setMuted',{muted:!state?.muted});
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('click',event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
    dialog.addEventListener('close',() => {
      if (active === current) active = undefined;
      dialog.remove();
      if (anchor?.isConnected) anchor.focus({preventScroll:true});
    },{once:true});
    paint();
    document.body.append(dialog);
    dialog.showModal();
    void refresh().catch(error => {
      if (active !== current) return;
      if (!state) status.textContent = '无法读取音量';
      report(error);
    });
  }
  return {
    attach(handle) { service = handle; },
    get available() { return Boolean(service?.descriptor.methods.getState && service?.descriptor.methods.setVolume); },
    observe, open,
    dispose() { const previous = active; active = service = undefined; previous?.close(); },
  };
}
