export type DesktopPlaybackAction='previous'|'toggle-play'|'next'|{type:'seek';time:number};
export interface DesktopAction {id:string;action:DesktopPlaybackAction|'ready';validForMs:number}
export interface DesktopPlaybackControls {send(action:DesktopPlaybackAction|'ready'):Promise<{actionId:string}>}
