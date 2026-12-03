<script setup lang="ts">
import { useLyricsDownload } from '../useLyricsDownload';
const {hasDownloadableCover,downloadCover,downloadLyrics,downloadableLyricFormats}=useLyricsDownload();
</script>
<template><button v-if="hasDownloadableCover()" type="button" @click="downloadCover">下载封面</button><button v-for="format in downloadableLyricFormats" :key="format" type="button" @click="downloadLyrics(format)">下载歌词 · {{format}}</button></template>
