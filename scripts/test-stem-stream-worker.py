"""Validate actual segment payloads and optional real-GPU throughput with a silent fixture."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import time
import wave
from types import SimpleNamespace
from unittest.mock import patch
import numpy as np
import torch

repo=Path(__file__).resolve().parents[1]
worker_path=repo/"plugins/stem-separation/source/backend/worker.py"
spec=importlib.util.spec_from_file_location("stem_worker_fixture", worker_path)
worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)
class Model:
    samplerate=44100;audio_channels=2
    sources=["drums","bass","other","vocals","guitar","piano"]
    def eval(self):return self
    def to(self, device):return self

base=(repo/".tmp").resolve();assert base.parent==repo.resolve();base.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(prefix="stem-stream-fixture-",dir=base) as folder:
    root=Path(folder).resolve();assert root.parent==base and root.name.startswith("stem-stream-fixture-")
    # Host-produced silent numeric PCM windows, not song files or music URLs.
    def prepare(index,fixture=None):
        start=max(0,index*worker.STREAM_FRAMES-worker.STREAM_CONTEXT)
        end=min(12*worker.MIX_RATE,index*worker.STREAM_FRAMES+worker.STREAM_FRAMES+worker.STREAM_CONTEXT)
        frames=max(0,end-start);pcm=root/f"input-{index}.f32";pcm.write_bytes(b"\0"*(frames*8) if fixture is None else fixture[start:end].astype("<f4").tobytes())
        return {"index":index,"pcmPath":str(pcm),"pcmStartFrame":start,"pcmFrames":frames,"outputPath":str(root/f"{index}.pcm")}
    request={"id":"12345678-abcd-1234-abcd-123456789abc","cacheDir":str(root),"model":"htdemucs_6s","device":"cpu",**prepare(0)}
    model=Model();options=[]
    def inference(model, normalized, **kwargs):
        options.append(kwargs)
        # Deterministic numerical (not musical) estimates, change per window
        # so the transition actually exercises overlap blending.
        values=torch.zeros((1,6,2,normalized.shape[-1]))
        values[:,3,:,:]=len(options)*1000000.
        return values
    with patch("demucs.pretrained.get_model",return_value=model) as pretrained,patch("demucs.apply.apply_model",side_effect=inference),patch.object(worker,"prepare_voice_model",return_value=(None,"cpu")),patch.object(worker,"split_voices",side_effect=lambda torch,session,vocals:(vocals*.75,vocals*.25)),contextlib.redirect_stdout(io.StringIO()):
        assert worker.stream_chunk(request)==worker.STREAM_FRAMES
        request.update(prepare(1));assert worker.stream_chunk(request)==worker.STREAM_FRAMES
        request.update(prepare(2));assert worker.stream_chunk(request)==worker.STREAM_FRAMES
        request.update(prepare(3));assert worker.stream_chunk(request)==0
        pretrained.assert_called_once()
    assert all(o["shifts"]==0 and o["split"] for o in options)
    a,b=[np.fromfile(root/f"{i}.pcm",dtype="<f4").reshape(-1,7,2) for i in (0,1)]
    assert a.shape==(worker.STREAM_FRAMES,7,2) and b.shape==a.shape
    np.testing.assert_allclose(a[-1,5],b[0,5],atol=1e-7)
    assert abs(float(b[worker.STREAM_BLEND-1,5,0]))>abs(float(b[0,5,0]))
    np.testing.assert_allclose(b.sum(axis=1),0,atol=1e-6)
    worker.close_stream(request["id"]);assert worker.stream_tail is None
    print("STEM_STREAM_EXACT_FOUR_SECOND_CHUNKS_OVERLAP_RESIDUAL_EOF_PASS",flush=True)
    if "--gpu" in os.sys.argv:
        model_cache=repo/"data/com.local.mono-player/plugin-data/org.mono.stem-separation/environment/models"
        assert (model_cache/"hub/checkpoints/5c90dfd2-34c22ccb.th").is_file()
        assert torch.cuda.is_available(),"CUDA not ready"
        worker.cached_model=None;worker.cached_model_key=None;worker.stream_tail=None
        request.update(cacheDir=str(model_cache),device="cuda")
        torch.cuda.reset_peak_memory_stats()
        fixture=np.random.default_rng(42).normal(0,.01,(12*worker.MIX_RATE,2)).astype("<f4")
        load=time.perf_counter();worker.prepare_model(request);session,variant=worker.prepare_voice_model(torch,str(model_cache),"cuda");assert variant=="cuda12" and session.get_providers()[0]=="CUDAExecutionProvider";torch.cuda.synchronize();load_seconds=time.perf_counter()-load
        times=[]
        for i in (0,1,2):
            request.update(prepare(i,fixture));request["outputPath"]=str(root/f"real{i}.pcm");started=time.perf_counter()
            frames=worker.stream_chunk(request);torch.cuda.synchronize();seconds=time.perf_counter()-started
            assert frames==worker.STREAM_FRAMES and (root/f"real{i}.pcm").stat().st_size==frames*56
            pcm=np.fromfile(root/f"real{i}.pcm",dtype="<f4").reshape(-1,7,2)
            np.testing.assert_allclose(pcm.sum(axis=1),fixture[i*worker.STREAM_FRAMES:(i+1)*worker.STREAM_FRAMES],atol=2e-6)
            assert np.isfinite(pcm).all() and np.any(pcm[:,5]) and np.any(pcm[:,6]),"actual lead/backing inference outputs two separate finite tracks"
            times.append(seconds);print("GPU_STREAM_CHUNK",i,"seconds",round(seconds,2),"rate",round(4/seconds,2),flush=True)
        print("ACTUAL_RTX_STREAM_FIXTURE",json.dumps({"device":torch.cuda.get_device_name(0),"loadSeconds":load_seconds,"chunkSeconds":times,"steadyRatio":8/sum(times[1:]),"peakMiB":torch.cuda.max_memory_allocated()/1048576}),flush=True)
