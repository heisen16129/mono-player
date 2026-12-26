export type DesktopPlaybackAction='previous'|'toggle-play'|'next'|{type:'seek';time:number};
export interface DesktopPlaybackControls {send(action:DesktopPlaybackAction):Promise<void>}
