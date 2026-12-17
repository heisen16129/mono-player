import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse } from '@vue/compiler-sfc';
import ts from 'typescript';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const elements = (node) => node.children.filter(child => child.type === 1);
const attribute = (node, key) => node.props.find(prop => prop.type === 6 && prop.name === key)?.value?.content;
const surface = parse(await read('./Surface.vue')).descriptor;
const lyrics = parse(await read('./LyricsView.vue')).descriptor;
const { outputText } = ts.transpileModule(await read('./presentation.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { createLyricsPresentation } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('same lyrics surface owns the fixed background and the sliding foreground', async () => {
  const [transition] = elements(surface.template.ast);
  assert.equal(transition.tag, 'Transition');
  assert.equal(attribute(transition, 'name'), 'lyrics-slide');
  assert.equal(elements(transition)[0].tag, 'LyricsView');

  const [view] = elements(lyrics.template.ast);
  assert.equal(attribute(view, 'class'), 'lyrics-view');
  const background = elements(view).find(child => attribute(child, 'class') === 'lyrics-background-surface');
  const overlay = elements(view).find(child => attribute(child, 'class') === 'lyrics-overlay');
  assert.ok(background && overlay,'existing background and foreground belong to a single instance');
  assert.equal(elements(background)[0].tag, 'LyricsHostBackgroundOutlet');
  const layout=await read('./styles/app-layout.css');
  assert.match(layout,/> :is\(\.lyrics-overlay,\.lyrics-collapse-slot,\.lyrics-effects\)\s*\{[^}]*transform:translateY/s);
  assert.doesNotMatch(layout,/held-backdrop|lyrics-background-surface[^{}]*\{[^}]*transform/);
  assert.doesNotMatch(surface.template.content,/duration="backdrop/);
  assert.match(surface.template.content,/lyrics-view-moving-background.*snapshot\.moveBackground/);
  const app=await read('../../App.vue');
  assert.match(app,/showThemeBackground[^\n]*[\s\S]{0,220}followsHomeLyricsBackground\.value/);
  assert.match(lyrics.scriptSetup.content, /props\.isOpen\s*\|\|\s*props\.isClosing/);
  assert.match(surface.scriptSetup.content, /isClosing:\s*!snapshot\.value\.isLyricsOpen\s*&&\s*snapshot\.value\.isLyricsTransitioning/);
});

test('lyrics remain in transition until leave completes; an old leave cannot hide a reopened view', () => {
  const service = createLyricsPresentation();
  service.toggle();
  assert.equal(service.getSnapshot().isLibraryVisible, false);
  service.finishEnter(service.getSnapshot().transitionId);
  assert.equal(service.getSnapshot().isLibraryVisible, false);
  service.close();
  const firstLeave = service.getSnapshot();
  assert.equal(firstLeave.isLyricsOpen, false);
  assert.equal(firstLeave.isLyricsTransitioning, true);
  assert.equal(firstLeave.isLibraryVisible, true);
  service.toggle();
  service.finishLeave(firstLeave.transitionId);
  assert.equal(service.getSnapshot().isLyricsOpen, true);
  assert.equal(service.getSnapshot().isLyricsTransitioning, true);
  service.close();
  service.finishLeave(service.getSnapshot().transitionId);
  assert.equal(service.getSnapshot().isLyricsTransitioning, false);
});

test('default open uses the full lyrics page; the background lease stays independent', async () => {
  const js=ts.transpileModule(await read('./backgroundOnly.ts'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  const {createLyricsPageLayerService}=await import('data:text/javascript,'+encodeURIComponent(js));
  const presentation=createLyricsPresentation();
  const layer=createLyricsPageLayerService(moveBackground=>{if(!presentation.getSnapshot().isLyricsOpen)presentation.toggle({moveBackground})});
  const home=Symbol(), replacement=Symbol();
  let updates=0;
  const unsubscribe=layer.subscribe(()=>updates++);
  layer.open({showLyrics:false,owner:home});
  assert.equal(presentation.getSnapshot().hasOpenedLyrics,false);
  assert.equal(presentation.getSnapshot().isLyricsOpen,false);
  assert.deepEqual(layer.getSnapshot(),{blur:false,wallLyrics:false});
  layer.open({showLyrics:false,owner:replacement,blur:true,wallLyrics:true});
  layer.closeBackground(home);
  assert.deepEqual(layer.getSnapshot(),{blur:true,wallLyrics:true});
  layer.open();
  assert.equal(presentation.getSnapshot().isLyricsOpen,true);
  layer.closeBackground(replacement);
  assert.equal(layer.getSnapshot(),undefined);
  assert.equal(presentation.getSnapshot().isLyricsOpen,true);
  unsubscribe();
  assert.equal(updates,3);
  assert.equal(presentation.getSnapshot().moveBackground,true);
  presentation.close();
  layer.open({moveBackground:false});
  assert.equal(presentation.getSnapshot().moveBackground,false);
  presentation.close();
  assert.equal(presentation.getSnapshot().moveBackground,false);
  presentation.finishLeave(presentation.getSnapshot().transitionId);
  layer.open();
  assert.equal(presentation.getSnapshot().moveBackground,true);
});

test('wall lyrics use the configured renderer slot, not extra lyric text', () => {
  const [view] = elements(lyrics.template.ast);
  const overlay=elements(view).find(child=>attribute(child,'class')==='lyrics-overlay');
  assert.equal(overlay.props.find(prop=>prop.name==='if')?.exp?.content,'!backgroundOnly || showWallLyrics');
  assert.ok(elements(overlay).some(child=>child.tag==='SlotOutlet' && attribute(child,'name')==='lyrics.renderer'));
  assert.doesNotMatch(lyrics.template.content,/lyrics-background-line|loadedLyricLines/);
});

test('only fixed-background lyrics clip an external home; the home itself does not move', async () => {
  const layout = await read('./styles/app-layout.css');
  const rules = layout.match(/\.mono-window[^{}]*external-interface\s*\{[^}]+\}/g) ?? [];
  assert.equal(rules.filter(rule=>rule.includes("clip-path")).length,3);
  assert.ok(rules.filter(rule=>rule.includes('clip-path')).every(rule=>rule.includes(':not(.lyrics-view-moving-background')));
  assert.match(rules[1],/transition:clip-path 460ms cubic-bezier\(0\.22,0\.76,0\.22,1\)/);
  assert.match(rules[2],/lyrics-slide-enter-to,\.lyrics-slide-leave-from/);
  assert.ok(rules.every(rule=>!rule.includes('transform:')));
});


test('an active home can independently register its enter and exit transitions', async () => {
  const service = createLyricsPresentation();
  const open = { kind:'home-fade', durationMs:250 };
  const close = { kind:'home-fade', durationMs:200 };
  const clearFirst = service.useHomeTransitions({open});
  const clear = service.useHomeTransitions({open,close});
  clearFirst();
  service.toggle();
  const opening = service.getSnapshot();
  assert.deepEqual(opening.homeTransitions, { open,close });
  assert.equal(opening.moveBackground,false);
  clear();
  assert.equal(service.getSnapshot().homeTransitions,opening.homeTransitions);
  service.close();
  assert.equal(service.getSnapshot().moveBackground,false);
  assert.deepEqual(service.getSnapshot().homeTransitions.close,close);
  service.finishLeave(service.getSnapshot().transitionId);
  service.toggle();
  assert.equal(service.getSnapshot().homeTransitions,undefined);
  assert.equal(service.getSnapshot().moveBackground,true);
  assert.match(surface.scriptSetup.content,/state.homeTransitions\?\.open/);
  assert.match(surface.scriptSetup.content,/state.homeTransitions\?\.close/);
  assert.match(surface.scriptSetup.content,/leave: leave \? \(reduceMotion \? 0 : leave.durationMs\) : 460/);
  const layout = await read('./styles/app-layout.css');
  assert.match(layout,/lyrics-home-fade-leave-from\)\)[^{]+external-interface\s*\{ opacity:0;/);
  assert.match(layout,/lyrics-home-fade-leave-to\)[^{]+external-interface\s*\{[^}]*opacity:1;/);
});
