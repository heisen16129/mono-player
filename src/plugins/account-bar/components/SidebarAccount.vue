<script setup lang="ts">
import { useSlotOutlet } from '../../ui-slots/renderer';
const AccountActions = useSlotOutlet();
import type { Locale } from '../../ui-language/types/locale';
import type { AppView } from '../../navigation/composables/useLibraryNavigation';
import SidebarAccountAvatar from './SidebarAccountAvatar.vue';
import SidebarAccountMeta from './SidebarAccountMeta.vue';

defineProps<{
  activeView: AppView;
  collapsed: boolean;
  locale: Locale;
}>();

</script>

<template>
  <div class="account" :class="{ 'is-collapsed': collapsed }">
    <span class="account-hover-surface" aria-hidden="true"></span>
    <SidebarAccountAvatar class="account-avatar" />
    <SidebarAccountMeta class="account-meta-position" :locale="locale" />
    <div class="account-actions">
      <AccountActions name="navigation.account-actions"
        :slot-props="{ activeView, locale }" />
    </div>
  </div>
</template>

<style scoped>
.account {
  position: relative;
  display: block;
  height: var(--smw-account-box-height, 50px);
  margin-top: auto;
  padding: 15px 0 0;
}

.account::before {
  position: absolute;
  z-index: 2;
  top: 0;
  left: 6px;
  width: calc(100% - 12px);
  height: 1px;
  background: var(--smw-border);
  content: '';
}

.account.is-collapsed {
  z-index: 40;
  align-self: flex-start;
  width: var(--smw-account-width-closed, 58px);
}

.account.is-collapsed::before {
  left: 0;
  width: var(--smw-account-visible-width, var(--smw-account-width-closed, 58px));
}

.account-hover-surface {
  display: none;
}

.account.is-collapsed .account-hover-surface {
  position: absolute;
  z-index: 0;
  top: 0;
  left: 0;
  display: block;
  width: var(--smw-account-visible-width, 58px);
  height: var(--smw-account-box-height, 50px);
  background: transparent;
}

@media (max-width: 820px) {
  .account.is-collapsed:is(:hover, :focus-within) { --smw-account-visible-width: 226px; }
}

.account > .account-avatar {
  position: absolute;
  z-index: 1;
  top: 15px;
  left: 12px;
}

.account-actions {
  position: absolute;
  z-index: 1;
  top: 15px;
  right: 6px;
  display: flex;
  gap: 2px;
  transition:
    opacity 150ms ease,
    transform var(--sidebar-motion-duration, 340ms) var(--sidebar-motion-easing, cubic-bezier(0.22, 0.76, 0.22, 1));
}

.account.is-collapsed .account-actions {
  top: 15px;
  right: calc(var(--smw-account-width-closed, 58px) - var(--smw-account-width-open, 226px) + 2px);
  gap: 2px;
  opacity: 0;
  pointer-events: none;
  transform: translateX(-8px) scale(0.96);
}

.account.is-collapsed:is(:hover, :focus-within) .account-actions {
  opacity: 1;
  pointer-events: auto;
  transition-delay: 45ms;
  transform: translateX(0) scale(1);
}

.account-meta-position {
  position: absolute;
  z-index: 1;
  top: 15px;
  left: 50px;
}

.account.is-collapsed .account-meta-position {
  max-width: 62px;
  opacity: 0;
  pointer-events: none;
  transform: translateX(-8px);
}

.account.is-collapsed:is(:hover, :focus-within) .account-meta-position {
  opacity: 1;
  transition-delay: 35ms;
  transform: translateX(0);
}

</style>
