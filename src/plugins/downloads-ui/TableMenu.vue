<script setup lang="ts">
import { watch } from 'vue';
import type { TableMenuRequest } from '../track-table/types/contextMenu';
import { usePluginContext } from '../remote-client/vue';
import { useDownloadState } from '../download-service/composables/useDownloadState';
import { usePluginService } from '../remote-client/useService';
import { createDownloadTrack } from './utils/downloadedTrack';
import type {} from './menu';
import type {} from '../track-context-menu';
import type {} from '../playlist-context-menu';
const props=defineProps<{request:TableMenuRequest}>(),ctx=usePluginContext();
const {downloadItems}=useDownloadState(usePluginService('mono.downloads'));
watch(()=>props.request,request=>{const item=downloadItems.value.find(item=>createDownloadTrack(item).id===request.track.id);if(!item)return;
  ctx.get('mono.track-context-menu')?.close();ctx.get('mono.playlist-context-menu')?.close();ctx.get('mono.downloads-ui.menu')?.open({item,x:request.x,y:request.y});
},{immediate:true,flush:'sync'});
</script><template></template>
