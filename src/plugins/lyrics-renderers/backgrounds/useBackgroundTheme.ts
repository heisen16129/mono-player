import { onMounted, ref, watch } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import type { Theme } from './folia/types';
export function useBackgroundTheme(){
 const player=usePlayerStore();
 const theme=ref<Theme>({backgroundColor:'#111111',primaryColor:'#eeeeee',secondaryColor:'#999999',accentColor:'#699cff'});
 function refresh(){const probe=document.createElement('span');Object.assign(probe.style,{position:'absolute',visibility:'hidden',color:'var(--smw-text-primary)',backgroundColor:'var(--smw-bg-workspace)',borderColor:'var(--smw-text-secondary)',outlineColor:'var(--smw-button-primary)'});document.body.appendChild(probe);const css=getComputedStyle(probe);theme.value={backgroundColor:css.backgroundColor,primaryColor:css.color,secondaryColor:css.borderColor,accentColor:css.outlineColor};probe.remove();}
 onMounted(refresh);watch(()=>[player.theme,player.customThemes],refresh,{deep:true,flush:'post'});
 return theme;
}
