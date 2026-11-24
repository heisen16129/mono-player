import { connectPlayback } from './playback.js';
const $ = selector => document.querySelector(selector);
const scene = $('#scene');
const covers = ['cover.jpg', 'cover-2.jpg'];
const names = ['全部歌曲', 'music', '收藏专辑', '本地音乐', '最近添加', '我的歌单'];
let shuffled = false;
function render(query = '') {
  for (const [side, selector] of ['#left-wall', '#right-wall'].entries()) {
    const wall = $(selector);
    wall.replaceChildren();
    for (let index = 0; index < 18; index++) {
      const title = names[(index + side + Number(shuffled)) % names.length];
      if (query && !title.includes(query)) continue;
      const card = document.createElement('button');
      card.className = 'poster';
      const image = document.createElement('img');
      image.src = covers[(index + side + Number(shuffled)) % covers.length];
      image.alt = '';
      const copy = document.createElement('span');
      copy.className = 'copy';
      const heading = document.createElement('strong');
      heading.textContent = title;
      const subtitle = document.createElement('small');
      subtitle.textContent = '本地 · 占位封面';
      copy.append(heading, subtitle);
      card.append(image, copy);
      card.addEventListener('click', () => {
        $('#detail-cover').src = image.src;
        $('#detail-title').textContent = title;
        $('#detail').showModal();
      });
      wall.append(card);
    }
  }
}
function togglePanel() {
  $('#panel').hidden = !$('#panel').hidden;
  $('#tools').setAttribute('aria-expanded', String(!$('#panel').hidden));
}
$('#tools').onclick = togglePanel;
$('#close-panel').onclick = togglePanel;
$('#settings-button').onclick = () => {
  $('#panel').hidden = false;
  $('#tools').setAttribute('aria-expanded', 'true');
};
$('#queue-toggle').onclick = () => { $('#queue').hidden = !$('#queue').hidden; };
$('#brightness').oninput = event => {
  scene.style.setProperty('--brightness', event.target.value / 100);
  $('#brightness-value').textContent = `${event.target.value}%`;
};
$('#tint').onclick = event => {
  const enabled = event.currentTarget.getAttribute('aria-pressed') !== 'true';
  event.currentTarget.setAttribute('aria-pressed', String(enabled));
  event.currentTarget.querySelector('.lattice-tools-toggle').classList.toggle('is-on', enabled);
  scene.style.setProperty('--tint', enabled ? '.2' : '0');
};
const transmission = ['柔光', '透光', '实色'];
let transmissionIndex = 0;
$('#transmission').onclick = () => {
  transmissionIndex = (transmissionIndex + 1) % 3;
  $('#transmission-value').textContent = transmission[transmissionIndex];
  document.querySelectorAll('.lattice-tools-panel').forEach(panel => {
    panel.style.background = ['rgb(0 0 0 / 40%)', 'rgb(0 0 0 / 18%)', '#29251d'][transmissionIndex];
  });
};
$('#lights').onclick = () => {
  const dark = scene.classList.toggle('dark');
  $('#lights').querySelectorAll('span').forEach((span, index) => span.classList.toggle('is-active', index === Number(dark)));
};
$('#shuffle').onclick = () => { shuffled = !shuffled; render($('#search').value); };
$('#density').onclick = () => scene.classList.toggle('compact');
$('#palette').onclick = () => {
  const cool = scene.classList.toggle('cool');
  scene.style.setProperty('--bg-color', cool ? '#191e29' : '#211d17');
  scene.style.setProperty('--text-accent', cool ? '#a4b9de' : '#d9b66d');
};
$('#reset').onclick = () => location.reload();
$('#search-button').onclick = () => {
  $('.search').hidden = !$('.search').hidden;
  if (!$('.search').hidden) $('#search').focus();
};
$('#search').oninput = event => render(event.target.value.trim());
$('#close-detail').onclick = () => $('#detail').close();
document.querySelectorAll('[data-tab]').forEach(button => {
  button.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach(tab => tab.classList.toggle('active', tab === button));
    $('#status').textContent = `${button.dataset.tab} · 页面外观预览，尚未接入曲库`;
  };
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#detail').open) {
    $('#panel').hidden = true;
    $('#tools').setAttribute('aria-expanded', 'false');
  }
});
render();
void connectPlayback();
