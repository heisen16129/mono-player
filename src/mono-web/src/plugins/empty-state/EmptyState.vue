<script setup lang="ts">
import { useEmptyState } from './vue';
const View = useEmptyState();
const props = defineProps<{ message: string; className?: string }>();
</script>
<template>
  <View v-bind="props">
    <template #icon><slot name="icon" /></template>
    <template #action><slot name="action" /></template>
  </View>
</template>
