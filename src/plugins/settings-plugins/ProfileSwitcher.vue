<script setup lang="ts">
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import { usePluginContext } from '../remote-client/vue';
const ctx = usePluginContext();
import { settingsText } from '../ui-language/settingsText';
import { onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import { createBuiltinProfile, listBuiltinProfiles, selectBuiltinProfile } from '../../services/builtinProfile';
import type { ProfileSelection } from '../../plugin-host/boot/profile';

defineProps<{ english: boolean }>();
const status = shallowRef<ProfileSelection>();
const chosen = ref('');
const name = ref('');
const busy = ref(false);
const error = ref('');
let active = true;
function message(failure: unknown): string {
  const code = failure && typeof failure === 'object' && 'code' in failure ? failure.code : '';
  if (code === 'CONFLICT') return settingsText('that.profile.already.exists');
  if (code === 'INVALID_ARGUMENT') return settingsText('check.the.name.or.configuration.use.a.lowercase.name.up.to.32.letters.digits.or');
  return settingsText('unable.to.update.profiles.the.running.profile.is.unchanged');
}
async function load() {
  if (!active || busy.value) return;
  busy.value = true; error.value = '';
  try {
    const next = await listBuiltinProfiles(ctx);
    if (active) { status.value = next; chosen.value = next.selected; }
  } catch (failure) { if (active) error.value = message(failure); }
  finally { if (active) busy.value = false; }
}
async function apply() {
  if (!active || busy.value || !chosen.value) return;
  busy.value = true; error.value = '';
  try {
    const next = await selectBuiltinProfile(ctx, chosen.value);
    if (active) status.value = next;
  } catch (failure) { if (active) error.value = message(failure); }
  finally { if (active) busy.value = false; }
}
async function create() {
  if (!active || busy.value || !name.value.trim()) return;
  busy.value = true; error.value = '';
  const created = name.value.trim();
  try {
    const next = await createBuiltinProfile(ctx, created);
    if (active) { status.value = next; chosen.value = created; name.value = ''; }
  } catch (failure) { if (active) error.value = message(failure); }
  finally { if (active) busy.value = false; }
}
let closeChanges: (() => Promise<void>) | undefined;
onMounted(async () => {
  try {
    const gateway=ctx.get('mono.gateway') as GatewayService;
    const subscription=await gateway.subscribe('mono.plugin-manager-service','profileChanged',() => { if(active)void load(); });
    if(!active){await subscription.close();return;}
    void subscription.done.catch(() => {});
    closeChanges=()=>subscription.close();
    await gateway.call('mono.plugin-manager-service','watchProfile',{});
    await load();
  } catch(failure){if(active)error.value=message(failure);}
});
onScopeDispose(() => { active = false; void closeChanges?.().catch(() => {}); });
</script>

<template>
  <details class="profile-switcher" open>
    <summary>{{ settingsText('plugin.profiles') }}</summary>
    <div class="profile-body">
      <template v-if="status">
        <p>{{ settingsText('running') }}：<strong>{{ status.current }}</strong></p>
        <label>{{ settingsText('next.launch') }}
          <select v-model="chosen" :disabled="busy" :aria-label="settingsText('plugin.profile')">
            <option v-for="item in status.names" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <button type="button" :disabled="busy || chosen === status.selected" @click="apply">{{ settingsText('use.next.launch') }}</button>
        <p v-if="status.current !== status.selected" role="status">{{ settingsText('restart.the.app.to.use') }} {{ status.selected }}</p>
        <label>{{ settingsText('new.profile') }}
          <input v-model="name" :disabled="busy" maxlength="32" :placeholder="settingsText('e.g.minimal')" :aria-label="settingsText('new.profile.name')" />
        </label>
        <button type="button" :disabled="busy || !name.trim()" @click="create">{{ settingsText('create') }}</button>
        <small>{{ settingsText('new.profiles.start.with.the.default.plugin.setup.and.share.your.music.library') }}</small>
      </template>
      <small v-else-if="busy" role="status">{{ settingsText('loading.profiles') }}</small>
      <p v-if="error" role="alert">{{ error }}</p>
      <button v-if="!status && !busy" type="button" @click="load">{{ settingsText('retry') }}</button>
    </div>
  </details>
</template>

<style scoped>
.profile-switcher { min-width: 0; border: 1px solid var(--smw-border); border-radius: 8px; }
.profile-body { display: grid; gap: 10px; padding: 12px; }
p { margin: 0; font-size: 12px; overflow-wrap: anywhere; }
label { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px; }
select, input { box-sizing: border-box; min-width: 0; width: 65%; padding: 7px 10px; border: 1px solid var(--smw-border); border-radius: 6px; background: var(--smw-bg-input); color: var(--smw-text-body); }
button { padding: 7px 10px; border: 1px solid var(--smw-border); border-radius: 6px; background: var(--smw-bg-input); color: var(--smw-text-body); cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
small { color: var(--smw-text-secondary); font-size: 11px; }
</style>
