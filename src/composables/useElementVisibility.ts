import { ref, onMounted, onBeforeUnmount } from 'vue';
export function useElementVisibility() {
  const element = ref<HTMLElement>(), visible = ref(false);
  let observer: IntersectionObserver | undefined;
  onMounted(() => {
    observer = new IntersectionObserver(entries => { visible.value = entries.some(entry => entry.isIntersecting); });
    if (element.value) observer.observe(element.value);
  });
  onBeforeUnmount(() => observer?.disconnect());
  return { element, visible };
}
