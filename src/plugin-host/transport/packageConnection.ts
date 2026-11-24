import { HOST_API_VERSION } from '../../../packages/plugin-contracts/src';
import { connectPage } from './pageConnection';

/** The outer frame contains only the host's fixed navigation container. */
export function connectPackagePage(...args: [...Parameters<typeof connectPage>, onClosed?: () => void]): () => void {
  const [frame,url,session,onClosed] = args;
  let active = true;
  let dispose = () => {};
  const receive = (event: MessageEvent) => {
    if (event.source === frame.contentWindow && event.origin === 'null'
      && event.data?.type === 'mono.frame.closed' && event.data.apiVersion === HOST_API_VERSION
      && Object.keys(event.data).sort().join(',') === 'apiVersion,type') dispose();
  };
  dispose = connectPage(frame,url,{...session, close: () => {
    window.removeEventListener('message',receive);
    if (active) { active = false; onClosed?.(); }
    return session.close();
  }});
  window.addEventListener('message',receive);
  return () => { active = false; window.removeEventListener('message',receive); dispose(); };
}
