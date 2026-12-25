"""Verify offline vocal and accompaniment export with numeric, non-music fixtures."""
import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import torch

REPO = Path(__file__).resolve().parents[1]
WORKER = REPO / "plugins" / "stem-separation" / "source" / "backend" / "worker.py"
spec = importlib.util.spec_from_file_location("mono_stem_worker_test", WORKER)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

class FixtureModel:
    sources = ["drums", "bass", "other", "vocals", "guitar", "piano"]
    samplerate = 44100
    audio_channels = 2
    def eval(self): return self
    def to(self, _): return self

# Four numerical frames only; no song is read, no model download or playback.
raw = np.array([[.20, .10], [.30, .10], [.25, .15], [.15, .05]], dtype="<f4")
wave = torch.from_numpy(raw.T.copy())
reference = wave.mean(0)
mean, scale = reference.mean(), reference.std().clamp_min(1e-8)
values = {"drums": .01, "bass": .02, "other": .09, "vocals": .03, "guitar": .04, "piano": .05}
parts = {name: torch.full_like(wave, value) for name, value in values.items()}
model = FixtureModel()
source_tensor = torch.stack([parts[name] for name in model.sources])

def inference(_model, _wave, **_options):
    return ((source_tensor - mean) / scale)[None]

with tempfile.TemporaryDirectory(prefix="stem-six-worker-", dir=REPO / ".tmp") as directory:
    root = Path(directory)
    with patch("demucs.pretrained.get_model", return_value=model) as get_model, \
         patch("demucs.apply.apply_model", side_effect=inference), \
         patch("imageio_ffmpeg.get_ffmpeg_exe", return_value="fixture-decoder"), \
         patch.object(worker.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=raw.tobytes(), stderr=b"")), \
         contextlib.redirect_stdout(io.StringIO()):
        worker.run({"source": "synthetic fixture", "outputDir": str(root), "cacheDir": str(root), "model": "htdemucs_6s", "device": "cpu"})
        get_model.assert_called_once_with("htdemucs_6s")
    import soundfile as sf
    vocals,rate=sf.read(str(root/"vocals.wav"),dtype="float32")
    accompaniment,_=sf.read(str(root/"accompaniment.wav"),dtype="float32")
    assert rate==44100 and vocals.shape==raw.shape and accompaniment.shape==raw.shape
    np.testing.assert_allclose(vocals,parts["vocals"].T.numpy(),atol=1e-4)
    expected=sum(parts[name] for name in model.sources if name!="vocals").T.numpy()
    np.testing.assert_allclose(accompaniment,expected,atol=1e-4)
print("STEM_OFFLINE_WAV_EXPORT_UNCHANGED_PASS")
