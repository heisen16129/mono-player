import assert from 'node:assert/strict';
import { createLyricsFollow } from '../plugins/miot/ui/views/lyricsFollow.ts';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const calls=[];
const panel={
  clientHeight:200,clientTop:0,scrollHeight:1600,scrollTop:40,
  getBoundingClientRect:()=>({top:0}),
  querySelector:()=>({offsetHeight:40,getBoundingClientRect:()=>({top:500-panel.scrollTop})}),
  scrollTo(opts){calls.push(opts);this.scrollTop=opts.top;},
};
const follow=createLyricsFollow(()=>true,30);
follow.center(panel);
assert.equal(panel.scrollTop,420);
follow.interrupt(panel,true);
panel.scrollTop=90;
await wait(70);
follow.center(panel);
assert.equal(panel.scrollTop,90,'pointer-down must remain detached even past idle period');
follow.releasePointers();
await wait(50);
assert.equal(panel.scrollTop,420,'follow resumes only after pointer release and idle');
follow.interrupt(panel);
panel.scrollTop=130;
await wait(15);
follow.onScroll(panel);
await wait(20);
assert.equal(panel.scrollTop,130,'manual momentum extends the hold');
await wait(25);
assert.equal(panel.scrollTop,420);
follow.interrupt(panel);
panel.scrollTop=0;
follow.reset();
await wait(60);
assert.equal(panel.scrollTop,0,'unmount or song change clears old timers');
follow.center(panel);
assert.equal(panel.scrollTop,420,'new track may follow immediately');
follow.reset();
console.log('MIOT_LYRICS_POINTER_HOLD_AND_CLEANUP_PASS');
