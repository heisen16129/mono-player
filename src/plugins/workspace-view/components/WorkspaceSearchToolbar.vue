<script setup lang="ts">
import { ref, watch } from 'vue';
import type {} from '../../search-input';
import { usePluginContext } from '../../remote-client/vue';
const SearchInput = usePluginContext()['mono.search-input'].component;

const props = defineProps<{
  modelValue: string;
  placeholder: string;
  live?: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();
const draftQuery = ref(props.modelValue);
watch(() => props.modelValue, value => { draftQuery.value = value; });

function updateQuery(value: string) {
  draftQuery.value = value;
  if (props.live) emit('update:modelValue', value);
}

function submitSearch(value: string) {
  if (props.live) return;
  draftQuery.value = value;
  emit('update:modelValue', value);
}
</script>

<template>
  <header class="workspace-toolbar">
    <SearchInput :model-value="draftQuery" :placeholder="placeholder" @update:model-value="updateQuery" @submit="submitSearch" />
  </header>
</template>

<style scoped>
.workspace-toolbar {
  min-height: 40px;
}

@media (max-height: 760px) and (min-width: 821px) {
  .workspace-toolbar {
    min-height: 36px;
  }
}

@media (max-height: 660px) and (min-width: 821px) {
  .workspace-toolbar {
    min-height: 32px;
  }
}
</style>
