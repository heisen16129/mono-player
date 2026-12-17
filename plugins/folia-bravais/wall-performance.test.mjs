import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expandWallBounds, needsWallCull } from './ui/wall-performance.js';

test('drag keeps mounted cards until entering the overscan edge margin', () => {
  const frame = { left:0, top:0, right:900, bottom:600 };
  const mounted = expandWallBounds(frame,420);
  const shifted = (x,y) => ({left:x, top:y, right:900+x, bottom:600+y});
  for (const [x,y] of [[10,-12],[260,0],[-260,260]]) assert.equal(needsWallCull(shifted(x,y),mounted,160),false);
  for (const [x,y] of [[261,0],[-261,0],[0,261],[0,-261],[2000,0]]) assert.equal(needsWallCull(shifted(x,y),mounted,160),true);
});
