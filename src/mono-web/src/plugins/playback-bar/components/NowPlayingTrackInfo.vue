<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
import type { Track } from '../../../types/music';
import { artistNames } from '../../../utils/artist';
import { usePluginService } from '../../remote-client/useService';
import { useMarqueeLinkHover } from '../../../composables/useMarqueeLinkHover';
import type {} from '../../artists-ui';

const props = defineProps<{
  activeTrack: Track | null;
  locale: Locale;
  lyricsOpen: boolean;
}>();

const titleRef = ref<HTMLElement | null>(null);
const titleTextRef = ref<HTMLElement | null>(null);
const artistRef = ref<HTMLElement | null>(null);
const artistTextRef = ref<HTMLElement | null>(null);
const isTitleOverflowing = ref(false);
const isArtistOverflowing = ref(false);
const { updatePointer: updateArtistPointer, refresh: refreshArtistHover, clear: clearArtistHover } = useMarqueeLinkHover(
  () => artistRef.value, () => isArtistOverflowing.value, '.artist-link',
);
const titleMarqueeDistance = ref('0px');
const artistMarqueeDistance = ref('0px');
const titleMarqueeDuration = ref('8s');
const artistMarqueeDuration = ref('8s');

const artists = computed(() => artistNames(props.activeTrack?.artist));
const artistText = computed(() => props.activeTrack ? artists.value.join(' & ') || t(props.locale, 'unknownArtist') : '');
const artistService = usePluginService('mono.artists-ui');

function measureOverflow(container: HTMLElement | null, text: HTMLElement | null) {
  if (!container || !text) return { overflowing: false, distance: '0px', duration: '8s' };
  const textWidth = text.scrollWidth;
  const distance = textWidth + 36;
  return {
    overflowing: textWidth - container.clientWidth > 1,
    distance: `${distance}px`,
    duration: `${Math.max(1, distance / 35)}s`,
  };
}

function measureTextOverflow() {
  const title = measureOverflow(titleRef.value, titleTextRef.value);
  isTitleOverflowing.value = title.overflowing;
  titleMarqueeDistance.value = title.distance;
  titleMarqueeDuration.value = title.duration;

  const artist = measureOverflow(artistRef.value, artistTextRef.value);
  isArtistOverflowing.value = artist.overflowing;
  artistMarqueeDistance.value = artist.distance;
  artistMarqueeDuration.value = artist.duration;
  void nextTick(refreshArtistHover);
}

watch(
  () => [props.activeTrack?.title, artistText.value, props.lyricsOpen, artistService.value] as const,
  () => {
    void nextTick(measureTextOverflow);
  },
);

onMounted(() => {
  measureTextOverflow();
  window.addEventListener('resize', measureTextOverflow);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', measureTextOverflow);
});
</script>

<template>
  <Transition name="info-roll" mode="out-in">
    <span v-if="!lyricsOpen" key="track" class="track-info" :class="{ 'is-empty': !activeTrack }">
      <strong
        ref="titleRef"
        :class="{ 'is-overflowing': isTitleOverflowing }"
        :style="{ '--title-marquee-distance': titleMarqueeDistance, '--title-marquee-duration': titleMarqueeDuration }"
      >
        <span class="title-marquee-track">
          <span ref="titleTextRef" class="title-marquee-text">{{ activeTrack?.title || t(locale, 'noMusic') }}</span>
          <span v-if="isTitleOverflowing" class="title-marquee-text" aria-hidden="true">{{ activeTrack?.title || t(locale, 'noMusic') }}</span>
        </span>
      </strong>
      <small
        ref="artistRef"
        :class="{ 'is-overflowing': isArtistOverflowing }"
        :style="{ '--artist-marquee-distance': artistMarqueeDistance, '--artist-marquee-duration': artistMarqueeDuration }"
        @pointerenter="updateArtistPointer"
        @pointermove="updateArtistPointer"
        @pointerleave="clearArtistHover"
        @pointercancel="clearArtistHover"
      >
        <span class="artist-marquee-track">
          <span ref="artistTextRef" class="artist-marquee-text">
            <template v-if="artistService && artists.length">
              <template v-for="(artist, index) in artists" :key="index">
                <span v-if="index > 0"> &amp; </span><button type="button" class="artist-link" @click.stop="artistService?.open(artist)">{{ artist }}</button>
              </template>
            </template>
            <template v-else>{{ artistText }}</template>
          </span>
          <span v-if="isArtistOverflowing" class="artist-marquee-text" aria-hidden="true">
            <template v-if="artistService && artists.length">
              <template v-for="(artist, index) in artists" :key="index">
                <span v-if="index > 0"> &amp; </span><button type="button" tabindex="-1" class="artist-link" @click.stop="artistService?.open(artist)">{{ artist }}</button>
              </template>
            </template>
            <template v-else>{{ artistText }}</template>
          </span>
        </span>
      </small>
    </span>
    <span v-else key="blank" class="track-info track-info-lyrics-open">
      <span aria-hidden="true"></span>
      <span aria-hidden="true"></span>
    </span>
  </Transition>
</template>

<style scoped>
.artist-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: inherit;
}

.artist-link.is-hovered,
.artist-link:focus-visible {
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, var(--smw-button-primary) 64%, transparent);
  text-underline-offset: 4px;
}

.artist-link.is-hovered {
  color: var(--smw-button-primary);
}

.track-info small.has-hovered-link {
  cursor: pointer;
}

.artist-link:focus-visible {
  border-radius: 4px;
  outline: 2px solid color-mix(in srgb, var(--smw-button-primary) 42%, transparent);
  outline-offset: 3px;
}

.info-roll-enter-active,
.info-roll-leave-active {
  transition:
    opacity 180ms ease,
    transform 220ms cubic-bezier(0.22, 0.76, 0.22, 1);
  transform-origin: 50% 50%;
  transform-style: preserve-3d;
}

.info-roll-enter-from {
  opacity: 0;
  transform: translateY(10px) rotateX(-54deg);
}

.info-roll-leave-to {
  opacity: 0;
  transform: translateY(-10px) rotateX(54deg);
}

.track-info {
  display: grid;
  width: 100%;
  height: 52px;
  align-content: space-between;
  box-sizing: border-box;
  gap: 0;
  min-width: 0;
  padding: 5px 0;
}

.track-info strong {
  display: block;
  min-width: 0;
  overflow: hidden;
  color: var(--smw-text-primary);
  font: var(--smw-font-nav);
  font-weight: var(--smw-font-weight-bold);
  white-space: nowrap;
}

.track-info strong.is-overflowing,
.track-info small.is-overflowing {
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 16px), transparent);
  mask-image: linear-gradient(to right, #000 calc(100% - 16px), transparent);
}

.title-marquee-track,
.artist-marquee-track {
  display: inline-flex;
  gap: 36px;
  min-width: 100%;
  transform: translateX(0);
}

.title-marquee-text,
.artist-marquee-text {
  flex: 0 0 auto;
}

.track-info:not(.is-empty) strong.is-overflowing:hover .title-marquee-track {
  animation: now-playing-title-marquee var(--title-marquee-duration) linear infinite;
}

.track-info:not(.is-empty) small.is-overflowing:hover .artist-marquee-track {
  animation: now-playing-artist-marquee var(--artist-marquee-duration) linear infinite;
}

@keyframes now-playing-title-marquee {
  0% {
    transform: translateX(0);
  }
  100% {
    transform: translateX(calc(0px - var(--title-marquee-distance, 0px)));
  }
}

@keyframes now-playing-artist-marquee {
  0% {
    transform: translateX(0);
  }
  100% {
    transform: translateX(calc(0px - var(--artist-marquee-distance, 0px)));
  }
}

.track-info.is-empty {
  align-content: center;
}

.track-info.is-empty strong {
  color: var(--smw-text-secondary);
}

.track-info.is-empty small {
  display: none;
}

.track-info small {
  display: block;
  min-width: 0;
  overflow: hidden;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
  white-space: nowrap;
}
</style>
