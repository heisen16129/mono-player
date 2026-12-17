import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundled = await build({ stdin: {
  contents: "export * from './ui/wall-camera.js'; export * from './ui/wall-axis.js';",
  resolveDir: new URL('.', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i,''),
}, bundle:true, write:false, format:'esm', platform:'node' });
const { createBravaisCamera, posterWindow, resolveSeamAxis } = await import('data:text/javascript,'+encodeURIComponent(bundled.outputFiles[0].text));
globalThis.window = {devicePixelRatio:1};
globalThis.cancelAnimationFrame = () => {};
let reduce = false, time = 0;
globalThis.matchMedia = () => ({matches:reduce});
Object.defineProperty(globalThis,'performance',{value:{now:() => time},configurable:true});

function fixture(width = 1280,height = 900) {
  const field = {clientWidth:width,clientHeight:height,addEventListener(){},removeEventListener(){}};
  const camera = createBravaisCamera(field,()=>{});
  return { camera, field, frame:(direction,variant=null,filtered=null,force=false)=>
    camera.frame(variant === 'full',true,false,filtered,variant,false,'solid',0,direction,force) };
}

test('auto options test the Folia viewport ratio in opposite directions', () => {
  const landscape = {width:1280,height:900}, portrait = {width:700,height:900};
  assert.deepEqual([resolveSeamAxis('auto',landscape),resolveSeamAxis('auto',portrait),
    resolveSeamAxis('auto-reverse',landscape),resolveSeamAxis('auto-reverse',portrait)],
  ['x','y','y','x']);
  assert.equal(resolveSeamAxis('horizontal',{width:900,height:400},true),'x');
  assert.equal(resolveSeamAxis('auto',{width:1000,height:1100}),'y');
});

test('horizontal Folia really splits the world by Y and uses row heights', () => {
  reduce=true;
  const {frame} = fixture();
  const home = frame('horizontal');
  assert.equal(home.geometry.seam.axis,'y');
  assert.equal(home.geometry.seam.width,72);
  assert.equal(home.anchorX,null);
  assert.ok(Number.isFinite(home.anchorY));
  assert.equal(home.geometry.left.x,home.geometry.right.x);
  assert.ok(home.geometry.left.y < home.geometry.right.y);
  assert.equal(home.geometry.tilt.deg,0);
  assert.ok(home.seam.startsWith('translateY'));
  const placements = posterWindow(home,[{title:'Fixture'}],null,null);
  assert.ok(placements.some(slot=>slot.side==='left') && placements.some(slot=>slot.side==='right'));
  for (const slot of placements) assert.equal(slot.side==='left',slot.centerY<home.anchorY);
  assert.equal(frame('horizontal','search').geometry.seam.width,212);
  assert.equal(frame('horizontal','spine').geometry.seam.width,52);
  const finite = frame('horizontal','full',{count:8,capacity:8});
  assert.equal(finite.finite.axis,'y');
  const directory = frame('horizontal','directory');
  assert.equal(directory.geometry.seam.axis,'x');
  assert.equal(directory.geometry.seam.width,420);
  assert.equal(frame('horizontal','full',null,true).geometry.seam.axis,'x');
});

test('axis changes close the current seam before opening the new side', () => {
  reduce=false; time=0;
  const {frame} = fixture();
  assert.equal(frame('vertical').geometry.seam.width,120);
  const initiating = frame('horizontal');
  assert.equal(initiating.geometry.seam.axis,'x');
  assert.equal(initiating.geometry.seam.width,120);
  time=180;
  const closing = frame('horizontal');
  assert.equal(closing.geometry.seam.axis,'x');
  assert.ok(closing.geometry.seam.width > 50 && closing.geometry.seam.width < 70);
  time=361;
  const opening = frame('horizontal');
  assert.equal(opening.geometry.seam.axis,'y');
  assert.equal(opening.geometry.seam.width,0);
  time=722;
  const settled = frame('horizontal');
  assert.equal(settled.geometry.seam.axis,'y');
  assert.equal(settled.geometry.seam.width,72);
});

test('a collection opens on the same axis, and restores the precise prior pose', () => {
  reduce=true;
  for (const [direction,dx,dy] of [['vertical',-180,35],['horizontal',40,75]]) {
    const {camera,frame}=fixture();
    frame(direction);
    camera.pan(dx,dy);
    const initial=frame(direction);
    const pose=camera.snapshot();
    const axis=initial.geometry.seam.axis;
    camera.restore(camera.planCollectionOpening(pose,direction));
    const opened=frame(direction,'full');
    assert.ok(Math.abs(opened.geometry.seam[axis]-initial.geometry.seam[axis])<1);
    assert.ok(opened.geometry.seam.width>initial.geometry.seam.width);
    camera.pan(108,80);
    camera.restore(pose);
    const back=frame(direction);
    assert.equal(back.left,initial.left);
    assert.equal(back.right,initial.right);
  }
});
