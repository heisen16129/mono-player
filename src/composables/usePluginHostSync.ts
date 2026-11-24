import { watch } from 'vue';
import { usePlayerStore } from '../stores/player';

// Public plugin mutations refresh saved data without replacing the playback queue.
export function usePluginHostSync() {
  const player = usePlayerStore();
  let seenLibrary=false;
  watch(() => player.getLibraryService(), (service, _previous, onCleanup) => {
    if (!service) return;
    const restore=seenLibrary;seenLibrary=true;
    let active = true;
    const stops: (()=>void)[] = [];
    let pending:Promise<void> = Promise.resolve();
    const current = () => active && player.getLibraryService() === service;
    onCleanup(() => { active=false; stops.forEach(stop=>stop()); });
    const report = (label:string,error:unknown) => {if(current())console.warn(label,error);};
    const refreshLibrary = () => {
      pending = pending.then(async () => {
        if(!current())return;
        const [tracks,directories,latest] = await Promise.all([
          service.list(),service.directories(),service.latest(), player.reloadRecentlyPlayed(), player.reloadFavorites(), player.reloadPlaylists(),
        ]);
        if(current()){player.tracks=tracks;player.latestAddedTracks=latest;player.settings.musicDirs=directories;player.settings.musicDir=directories[0]??'';}
      }).catch(error=>report('[Library] 曲库同步失败',error));
    };
    const handlers = {
      changed: refreshLibrary,
      favoritesChanged: () => {if(current())void player.reloadFavorites().catch(error=>report('[Favorites]',error));},
      playlistsChanged: () => {if(current())void player.reloadPlaylists().catch(error=>report('[Playlists]',error));},
      recentChanged: () => {if(current())void player.reloadRecentlyPlayed().catch(error=>report('[Recently played]',error));},
    };
    void (async()=>{
      for(const topic of Object.keys(handlers) as (keyof typeof handlers)[]) {
        if(!current())return;
        const stop=await service.on(topic,()=>{if(current())handlers[topic]();});
        if(!current()){stop();return;}
        stops.push(stop);
      }
      if(restore && current())refreshLibrary();
    })().catch(error=>{
      stops.splice(0).forEach(stop=>stop());
      report('[Library] 事件订阅失败',error);
    });
  }, {immediate:true,flush:'sync'});
}
