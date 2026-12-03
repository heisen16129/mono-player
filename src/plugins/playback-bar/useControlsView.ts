import { shallowRef,watch } from 'vue';
import { usePluginService } from '../remote-client/useService';
import type {} from './index';
import type { Component } from 'vue';
export function usePlaybackControlsView(){const service=usePluginService('mono.playback-bar.controls'),view=shallowRef<Component|null>(null);
 watch(service,(current,_previous,cleanup)=>{const sync=()=>{view.value=current?.getSnapshot()??null;};if(current)cleanup(current.subscribe(sync));sync();},{immediate:true,flush:'sync'});return view;
}
