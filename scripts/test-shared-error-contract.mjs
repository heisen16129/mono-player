import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from 'esbuild';

const root=path.resolve('.').replaceAll('\\','/');
const entry=`
import assert from 'node:assert/strict';
import shared from ${JSON.stringify(root+'/src/mono-host/contracts/ipc/error-codes.json')};
import {createDesktopHostClient} from ${JSON.stringify(root+'/src/mono-desktop/client/host.ts')};
import {HostCallError} from ${JSON.stringify(root+'/src/mono-web/src/plugins/connection/client.ts')};
import {hostResponseCode,hostErrorFromResponseCode,isHostErrorCode} from ${JSON.stringify(root+'/src/mono-web/contracts/src/index.ts')};
let reply={code:1,message:'ok',data:{ready:true}},reject;
const client=createDesktopHostClient({
  async invoke(){if(reject!==undefined)throw reject;return reply;},
  async listen(){if(reject!==undefined)throw reject;return ()=>{};}
});
const id={pluginId:'mono.fixture',instanceId:'fixture'};
const request={apiVersion:2,requestId:'fixture',method:'services.call',params:{}};
assert.deepEqual(await client.request(id,request),{ready:true});
for(const [name,code] of Object.entries(shared)){
 assert.ok(isHostErrorCode(name));
 assert.equal(hostResponseCode(name),code);
 assert.equal(hostErrorFromResponseCode(code),name);
 const details={cause:'fixture'};
 const verify=error=>error instanceof HostCallError && error.code===name && error.message==='fixture' && error.details?.cause==='fixture';
 reject=undefined;reply={code,message:'fixture',data:details};
 await assert.rejects(client.request(id,request),verify);
 reject={code:name,message:'fixture',details};
 await assert.rejects(client.request(id,request),verify);
 await assert.rejects(client.bootstrap('application'),verify);
 await assert.rejects(client.listenRemoteEvents('fixture',()=>{}),verify);
}
assert.equal(isHostErrorCode('ServiceUnavailable'),false);
reject={code:'ServiceUnavailable',message:'fixture'};
await assert.rejects(client.request(id,request),error=>error instanceof HostCallError && error.code==='INTERNAL');
console.log('MONO_SHARED_ERROR_CONTRACT_PASS: all nine shared codes, numeric response and native rejection preserve details, noncanonical names rejected');
`;
const result=await build({stdin:{contents:entry,resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,logLevel:'error'});
await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
