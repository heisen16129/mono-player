"""Exercise stream job commit, source identity, bounded cache and cleanup."""
import json, os, runpy, tempfile, uuid
from pathlib import Path
from unittest.mock import patch
import contextlib, io
repo=Path(__file__).resolve().parents[1];base=(repo/".tmp").resolve();assert base.parent==repo.resolve();base.mkdir(exist_ok=True)
job=repo/"plugins/stem-separation/source/backend/jobs.py"
with tempfile.TemporaryDirectory(prefix="stem-stream-jobs-",dir=base) as tmp:
 root=Path(tmp).resolve();assert root.parent==base and root.name.startswith("stem-stream-jobs-")
 src=root/"fixture.file";src.write_bytes(b"fixture numeric input")
 ns=runpy.run_path(str(job));dispatch=ns['dispatch']; globals_=dispatch.__globals__; requests=[];closed=[]
 def chunk(request):
  requests.append(request);Path(request['outputPath']).write_bytes(b'\0'*112);return 2
 globals_['worker_namespace']={'stream_chunk':chunk,'close_stream':lambda id:closed.append(id)}
 def call(**request):
  buffer=io.StringIO()
  with contextlib.redirect_stdout(buffer):dispatch(request)
  return json.loads(buffer.getvalue().splitlines()[-1])
 session='12345678-abcd-1234-abcd-123456789abc'
 with patch.dict(os.environ,{'MONO_PLUGIN_DATA_DIR':str(root)}):
  pcm_root=root/'pcm-windows';pcm_root.mkdir()
  def request(index,source_key='a'*64):
   pcm=pcm_root/(str(uuid.uuid4())+'.f32');pcm.write_bytes(b'\0'*16)
   return {'action':'streamChunk','sourceKey':source_key,'id':session,'index':index,'device':'cpu','pcmPath':str(pcm),'pcmFrames':2,'pcmStartFrame':index*176400}
  req=request(0)
  result=call(**req);assert result['frames']==2 and result['cache']==f'output/track-mix-v1/{session}/0.pcm'
  assert (root/result['cache']).read_bytes()==b'\0'*112
  assert not Path(req['pcmPath']).exists() and call(**request(0))['reused'] and len(requests)==1
  for index in range(1,22):call(**request(index))
  directory=root/'output/track-mix-v1'/session;assert len(list(directory.glob('*.pcm')))==16
  changed=root/'other.file';changed.write_bytes(b'different')
  try:call(**request(30,'b'*64))
  except ValueError:pass
  else:raise AssertionError('stale stream source accepted')
  assert call(action='streamClose',id=session)['stage']=='cleaned'
  assert not directory.exists() and closed==[session] and src.is_file() and changed.is_file() and not list(pcm_root.glob('*.f32'))
print('STEM_STREAM_JOB_ATOMIC_COMMIT_REUSE_SOURCE_PRUNE_CLEANUP_PASS')
