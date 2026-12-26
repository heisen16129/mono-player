<script setup lang="ts">
import type {} from '../../search-input';
import { usePluginContext } from '../../remote-client/vue';
const SearchInput = usePluginContext()['mono.search-input'].component;

defineProps<{
  modelValue: string;
  placeholder: string;
}>();

defineEmits<{
  submit: [value: string];
  'update:modelValue': [value: string];
}>();
</script>

<template>
  <SearchInput
    :model-value="modelValue"
    root-class="lyrics-search-input"
    :placeholder="placeholder"
    @update:model-value="$emit('update:modelValue', $event)"
    @submit="$emit('submit', $event)"
  />
</template>
