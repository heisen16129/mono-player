import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/document.css?inline';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import type { DesktopPlaybackContent } from './services/playbackContent';
import type {DesktopPlaybackControls} from '../../../packages/plugin-contracts/src/desktop-actions';
import type {DesktopLyricsWindow} from '../../../packages/plugin-contracts/src/desktop-window';
import type { Component } from 'vue';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { LyricsParser } from '../../../packages/plugin-contracts/src/lyrics';
import { createLyricsParserPlugin } from '../lyrics-parser';
import DesktopSurface from './DesktopSurface.vue';
import { createDesktopStyles, withDesktopStyles } from './styles';
import { createCardLyricsPlugin } from './card';

export function createDesktopLyricsPlugin(parse: LyricsParser['parse'],backend:DesktopLyricsWindow,controls:DesktopPlaybackControls): Plugin<void> {
  return {
    name: 'mono.desktop-lyrics',
    async apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 125 }]);
  await (ctx as RemoteContext).remote.$mount({namespace: 'mono.settings', methods:['read','update'],events:['changed']});
      await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.desktop-access', methods: ['closeWindow'] });
      await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.desktop-card', methods: ['publish'] });
      const styles = createDesktopStyles();
      await ctx.plugin(createCardLyricsPlugin(styles));
      let active=true;ctx.effect(()=>()=>{active=false;});
      ctx.provide('mono.desktop-lyrics.controls',{async send(action){
        if(!active)throw new Error('Desktop controls have stopped');let result;try{result=await controls.send(action);}catch(error){if(!active)throw new Error('Desktop controls have stopped');throw error;}
        if(!active)throw new Error('Desktop controls have stopped');return result;
      }});
      ctx.provide('mono.desktop-lyrics.window',{async resize(size){
        if(!active)throw new Error('Desktop window service has stopped');
        try{await backend.resize(size);}catch(error){if(!active)throw new Error('Desktop window service has stopped');throw error;}
        if(!active)throw new Error('Desktop window service has stopped');
      }});
      await ctx.plugin(createLyricsParserPlugin(parse));
      ctx.provide('mono.desktop-lyrics.page', {component: withArtwork(withPluginContext(withDesktopStyles(DesktopSurface, styles), ctx), ctx)});
    },
  };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.desktop-lyrics.clock': import('../playback/clock').PlaybackClockController }
  interface Context { 'mono.desktop-lyrics.content': DesktopPlaybackContent; 'mono.desktop-lyrics.controls':DesktopPlaybackControls; 'mono.desktop-lyrics.window':DesktopLyricsWindow; 'mono.desktop-lyrics.page': {component: Component} }
}
