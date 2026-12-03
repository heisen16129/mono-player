<script setup lang="ts">
import { computed } from 'vue';
import { PauseCircle, PlayCircle, RotateCcw, Trash2, XCircle } from '@lucide/vue';
import type { DownloadItem } from '../../../types/music';
import { useDownloadPageActions } from '../useActions';
import { usePluginContext } from '../../remote-client/vue';
import type {} from '../menu';
const props = defineProps<{item:DownloadItem;action:'retryDownload'|'resumeDownload'|'pauseDownload'|'deleteDownload'|'clearRecord'}>();
const actions = useDownloadPageActions(), ctx = usePluginContext();
const options = {retryDownload:{status:'failed',label:'重试',icon:RotateCcw},resumeDownload:{status:'paused',label:'继续',icon:PlayCircle},pauseDownload:{status:'downloading',label:'暂停',icon:PauseCircle},deleteDownload:{status:'downloaded',label:'删除本地下载',icon:Trash2},clearRecord:{status:null,label:'清除记录',icon:XCircle}};
const option = computed(() => options[props.action]);
function run() { ctx.get('mono.downloads-ui.menu')?.close(); void actions[props.action](props.item); }
</script>
<template><button v-if="!option.status || item.status===option.status" type="button" role="menuitem" @click="run"><component :is="option.icon" :size="16" />{{option.label}}</button></template>
