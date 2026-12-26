import type { ConfigSnapshot } from './config';

export interface ConfigChangedEvent {
  type:'mono.host.event';
  apiVersion:2;
  topic:'config.changed';
  sequence:number;
  data:ConfigSnapshot;
}
export interface EventAcknowledgement {
  type:'mono.host.event.ack';
  apiVersion:2;
  sequence:number;
}
