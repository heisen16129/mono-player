<script setup lang="ts">
import { Captions } from '@lucide/vue';
import type { Ref } from 'vue';
import SidebarAccountActionButton from '../../account-bar/SidebarAccountActionButton.vue';
import type { Locale } from '../../ui-language/types/locale';

defineOptions({ inheritAttrs: false });
defineProps<{ locale: Locale; isStyleOpen: Readonly<Ref<boolean>>; openLyricsStyle: () => void }>();
</script>

<template>
  <SidebarAccountActionButton :active="isStyleOpen.value"
    :label="locale === 'en-US' ? 'Lyrics style' : '歌词样式'"
    aria-haspopup="dialog" @action="openLyricsStyle">
    <template #icon><Captions :size="18" aria-hidden="true" /></template>
  </SidebarAccountActionButton>
</template>
