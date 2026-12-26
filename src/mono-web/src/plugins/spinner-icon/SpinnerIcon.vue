<script setup lang="ts">
import { useSpinnerIcon } from './vue';
const Icon = useSpinnerIcon();
const props = defineProps<{ size?: number }>();
</script>
<template><Icon v-bind="props" /></template>
