// Folia's PlaylistSelectionDialog / Sheet visual structure, backed by Mono services.
const paths = {
  close: 'm6 6 12 12M18 6 6 18', plus: 'M12 5v14M5 12h14',
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z',
  music: 'M9 18V5l12-2v13M9 18a3 2 0 1 1-3-2 3 2 0 0 1 3 2Zm12-2a3 2 0 1 1-3-2 3 2 0 0 1 3 2Z',
  list: 'M3 5h17M3 10h12M3 15h8m8 4v-7l3 1m-3 6a2 2 0 1 1-2-2 2 2 0 0 1 2 2Z',
  check: 'm5 12 4 4L19 6', search: 'M21 21l-4.4-4.4m1.4-5.1a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z',
};
const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="'+(name==='heart'?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text != null) item.textContent = text;
  return item;
}
function thumb(kind, url) {
  const span = node('span','folia-picker-thumb'+(kind==='heart'?' is-liked':''));
  span.innerHTML = icon(kind);
  if (url) {
    const image = node('img');
    image.alt = '';
    image.decoding = 'async';
    image.onerror = () => image.remove();
    image.src = url;
    span.append(image);
  }
  return span;
}

export function showPlaylistPicker({ card, origin, cover, load, select, create, tried, onClose, onError }) {
  const dialog = node('dialog','bravais-song-playlists');
  dialog.setAttribute('aria-labelledby','folia-playlist-picker-title');
  const header = node('header'), title = node('h2','','收藏到歌单');
  title.id = 'folia-playlist-picker-title';
  const close = node('button','folia-picker-close');
  close.type = 'button'; close.setAttribute('aria-label','关闭'); close.innerHTML = icon('close');
  header.append(title, close);
  const body = node('div','folia-picker-body');
  const subject = node('div','folia-picker-subject');
  subject.setAttribute('data-playlist-picker-subject','');
  const text = node('span','folia-picker-copy');
  text.append(node('strong','',card.title), node('small','',[card.subtitle, card.raw?.sourceName || '本地'].filter(Boolean).join(' · ')));
  subject.append(thumb('music',cover),text);
  const searchLabel = node('label','folia-picker-search');
  searchLabel.innerHTML = icon('search');
  const search = node('input'); search.type = 'search'; search.placeholder = '搜索歌单'; search.setAttribute('aria-label','搜索歌单');
  searchLabel.hidden = true; searchLabel.append(search);
  const status = node('p','folia-picker-status','正在读取歌单…'); status.setAttribute('role','status');
  const list = node('div','folia-picker-list'); list.hidden = true; list.setAttribute('role','list');
  const add = node('button','folia-picker-create'); add.type = 'button'; add.innerHTML = icon('plus')+'新建歌单';
  add.setAttribute('data-playlist-picker-create',''); add.hidden = !create;
  const draft = node('div','folia-picker-draft'); draft.hidden = true;
  const name = node('input'); name.required = true; name.maxLength = 120; name.placeholder = '输入歌单名称'; name.setAttribute('aria-label','歌单名称');
  const submit = node('button','', '创建并添加'); submit.type = 'button'; submit.disabled = true;
  draft.append(name,submit);
  body.append(subject,searchLabel,list,status,add,draft);
  dialog.append(header,body); document.body.append(dialog);
  let entries = [], busy = false;
  const update = () => {
    const needle = search.value.trim().toLocaleLowerCase();
    const shown = needle ? entries.filter(item => !item.liked && item.name.toLocaleLowerCase().includes(needle)) : entries;
    list.replaceChildren();
    list.hidden = !shown.length;
    status.hidden = !!shown.length;
    status.textContent = needle ? '没有匹配的歌单' : '还没有歌单';
    for (const row of shown) {
      const button = node('button','folia-picker-row');
      button.type = 'button';
      button.setAttribute('data-playlist-picker-item',row.liked?'liked':'playlist');
      button.setAttribute('role','listitem');
      const label = node('span','folia-picker-copy');
      label.append(node('strong','',row.name));
      if (Number.isFinite(row.count)) label.append(node('small','',row.count+' 首歌曲'));
      const note = node('span',row.note?'folia-picker-note':'folia-picker-note is-reveal');
      if (row.note) note.textContent = row.note; else note.innerHTML = icon('plus');
      button.append(thumb(row.liked?'heart':'list',row.cover),label,note);
      button.disabled = busy || !!row.unavailable;
      button.onclick = () => void run(() => select(row));
      list.append(button);
    }
  };
  function lock(value) {
    busy = value;
    close.disabled = add.disabled = name.disabled = search.disabled = value;
    submit.disabled = value || !name.value.trim();
    for (const item of list.children) {
      if (value) item.disabled = true;
    }
    if (!value) update();
  }
  async function run(action) {
    if (busy || !dialog.open) return;
    lock(true);
    try { await action(); if (dialog.open) dialog.close(); }
    catch (error) {
      if (!dialog.open) return;
      lock(false); status.hidden = false; status.textContent = '未能保存，请重试';
      onError(error);
    }
  }
  close.onclick = () => { if (!busy) dialog.close(); };
  dialog.addEventListener('cancel',event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('click',event => {
    if (!busy && event.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    }
  });
  dialog.addEventListener('close',() => {
    dialog.remove(); onClose(dialog);
    if (origin?.isConnected) origin.focus({preventScroll:true});
  },{once:true});
  search.oninput = update;
  add.onclick = () => { add.hidden = true; draft.hidden = false; name.focus(); };
  name.oninput = () => { submit.disabled = busy || !name.value.trim(); };
  const submitCreate = () => {
    if (create && !draft.hidden && name.value.trim()) void run(() => create(name.value.trim()));
  };
  name.onkeydown = event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      submitCreate();
    } else if (event.key === 'Escape' && !busy) {
      event.preventDefault(); event.stopPropagation(); draft.hidden = true; add.hidden = false;
      name.value = ''; submit.disabled = true; add.focus();
    }
  };
  submit.onclick = submitCreate;
  dialog.showModal();
  void load().then(value => {
    if (!dialog.open) return;
    entries = value.map(item => !item.note && item.id === tried ? { ...item, note:'上次用的' } : item);
    searchLabel.hidden = entries.filter(item => !item.liked).length <= 6;
    update();
  }).catch(error => {
    if (!dialog.open) return;
    status.hidden = false; status.textContent = '未能读取歌单'; onError(error);
  });
  return dialog;
}
