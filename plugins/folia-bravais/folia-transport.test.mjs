import assert from 'node:assert/strict';
import test from 'node:test';
import { formatTransportTime, transportPercent, mountFoliaTransport } from './ui/folia-transport.js';

class Node {
  constructor(id) {
    this.id = id;
    this.dataset = {};
    this.attrs = {};
    this.events = {};
    this.children = [];
    this._classes = new Set();
    this.classList = {
      add: name => this._classes.add(name),
      contains: name => this._classes.has(name),
      toggle: (name,on) => on ? this._classes.add(name) : this._classes.delete(name),
    };
    this.style = { setProperty: (key,value) => this.attrs[key] = value };
  }
  addEventListener(name, fn) { this.events[name] = fn; }
  fire(name, options = {}) { this.events[name]?.({ stopPropagation(){}, preventDefault(){}, ...options }); }
  setAttribute(key, value) { this.attrs[key] = value; }
  removeAttribute(key) { delete this.attrs[key]; }
  get childElementCount() { return this.children.length; }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(item => item !== this); }
  append(...nodes) { for (const node of nodes) { node.remove(); node.parentElement = this; this.children.push(node); } }
  replaceChildren(...nodes) { for (const node of this.children) node.parentElement = undefined; this.children = []; this.append(...nodes); }
  contains(target) { return this === target || this.children.some(node => node.contains(target)); }
  querySelector(query) { return this.id === query.slice(1) ? this : this.children.map(node => node.querySelector(query)).find(Boolean); }
  focus() { this.fire('focusin'); }
}
globalThis.document = new Node();
document.createElement = () => new Node();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('percent clamps and never shows NaN on disabled/unknown duration', () => {
  assert.equal(formatTransportTime(136), '02:16');
  assert.equal(formatTransportTime(undefined), '00:00');
  assert.equal(formatTransportTime(3661), '61:01');
  assert.equal(transportPercent(5,20),25);
  assert.equal(transportPercent(50,20),100);
  assert.equal(transportPercent(-1,20),0);
  assert.equal(transportPercent(0,0),0);
  assert.equal(transportPercent('unknown',20),0);
});

test('existing Mono controls are retained; Folia hover opens, then settles quick actions', async () => {
  const footer = new Node('transport');
  const ids = ['previous', 'pause', 'next', 'position', 'seek', 'duration'];
  const nodes = ids.map(id => new Node(id));
  footer.append(...nodes);
  let quick = 0;
  const controls = mountFoliaTransport(footer, { actions: [{ id:'favorite', label:'Favorite', icon:'like', run:()=>quick++ }] });
  for (let n=0;n<ids.length;n++) assert.equal(footer.querySelector('#'+ids[n]),nodes[n]);
  controls.update({ title:'Playing', isPlaying:true, canPlay:true, duration:5 });
  assert.equal(footer.querySelector('#pause').dataset.foliaIcon,'pause');
  assert.equal(footer.classList.contains('is-capsule-expanded'),false);
  footer.fire('pointerenter',{pointerType:'mouse'});
  await delay(45);
  assert.equal(footer.classList.contains('is-capsule-expanded'),true);
  assert.equal(footer.classList.contains('shows-capsule-quick'),false);
  await delay(240);
  assert.equal(footer.classList.contains('shows-capsule-quick'),true);
  footer.children[0].children[0].children[0].fire('click');
  await delay(0);
  assert.equal(quick,1);
  footer.fire('pointerleave',{pointerType:'mouse'});
  await delay(130);
  assert.equal(footer.classList.contains('is-capsule-expanded'),false);
  controls.dispose();
});

test('hover reveals controls independently of seek readiness', async () => {
  const footer = new Node('transport');
  footer.append(...['previous','pause','next','position','seek','duration'].map(id => new Node(id)));
  const seek = footer.querySelector('#seek');
  const play = footer.querySelector('#pause');
  seek.disabled = true;
  const controls = mountFoliaTransport(footer);
  try {
    controls.update({ title:'Song', canPlay:true, duration:null });
    footer.fire('pointerenter',{pointerType:'mouse'});
    await delay(45);
    assert.equal(footer.classList.contains('is-capsule-expanded'),true);
    assert.equal(play.disabled,false);
    assert.equal(seek.disabled,true);
    controls.update({ canPlay:false, duration:null });
    assert.equal(footer.classList.contains('is-capsule-expanded'),true);
    assert.equal(play.disabled,true);
  } finally { controls.dispose(); }
});

test('touch opens expanded capsule with quick controls without hover; seek paint updates percentage', () => {
  const footer = new Node('transport');
  footer.append(...['previous','pause','next','position','seek','duration'].map(id => new Node(id)));
  const controls = mountFoliaTransport(footer, { actions: [{ id:'playback', label:'Playback', icon:'player', run() {} }] });
  const seek = footer.querySelector('#seek');
  seek.max=45; seek.value=30;
  controls.update({ title:'Song', canPlay:true, duration:45 });
  footer.fire('pointerdown',{pointerType:'touch'});
  assert.equal(footer.classList.contains('shows-capsule-quick'),true);
  assert.equal(seek.parentElement.attrs['--folia-seek-pct'], '66.66666666666666%');
  document.fire('pointerdown',{target:new Node()});
  assert.equal(footer.classList.contains('is-capsule-expanded'),false);
  controls.dispose();
});
