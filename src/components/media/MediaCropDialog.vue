<script setup lang="ts">
withDefaults(defineProps<{ title: string; zIndex: number; busy?: boolean }>(), { busy: false });
const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <Teleport to="body">
    <div class="crop-mask" :style="{ zIndex }" role="presentation" @click.self="!busy && emit('close')">
      <section class="crop-modal" role="dialog" aria-modal="true" :aria-label="title">
        <h2>{{ title }}</h2>
        <slot />
        <footer class="crop-actions"><slot name="actions" /></footer>
        <slot name="status" />
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.crop-mask { position: fixed; inset: 0 0 var(--player-height) 0; display: grid; place-items: center; padding: 24px; background: rgba(15, 23, 42, .34); backdrop-filter: blur(5px); }
.crop-modal { isolation: isolate; width: min(578px, 100%); max-height: calc(100vh - var(--player-height) - 48px); box-sizing: border-box; padding: 28px; overflow: auto; border: 1px solid var(--smw-border); border-radius: 18px; color: var(--smw-text-body); background: var(--smw-bg-workspace); box-shadow: 0 24px 72px rgba(15, 23, 42, .24); }
h2 { margin: 0 0 22px; color: var(--smw-text-primary); font-size: 20px; font-weight: 720; text-align: center; }
.crop-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 24px; }
.crop-actions :slotted(button) { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 36px; padding: 0 12px; border: 1px solid var(--smw-border); border-radius: 8px; color: var(--smw-text-body); background: var(--smw-bg-input); font: inherit; font-size: 12px; font-weight: 650; cursor: pointer; }
.crop-actions :slotted(button:hover:not(:disabled)) { background: var(--smw-bg-hover); }
.crop-actions :slotted(button.primary) { border-color: var(--smw-button-primary); color: var(--smw-button-primary-text, #fff); background: var(--smw-button-primary); }
.crop-actions :slotted(button.primary:hover:not(:disabled)) { filter: brightness(.96); }
.crop-actions :slotted(button:disabled) { opacity: .45; cursor: default; }
@media (max-width: 680px) {
  .crop-mask { padding: 16px; }
  .crop-modal { max-height: calc(100vh - var(--player-height) - 32px); padding: 24px; }
}
</style>
