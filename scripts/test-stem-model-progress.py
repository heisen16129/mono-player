"""Exercise the real progress adapter without downloading models or audio."""
import contextlib
import io
import json
import runpy
import sys
import types
import unittest.mock as mock
from pathlib import Path

checker = Path(__file__).resolve().parents[1] / "plugins/stem-separation/source/backend/check_environment.py"

def exercise(total, fail=False):
    original_tqdm = object()
    hub = types.SimpleNamespace(tqdm=original_tqdm)
    torch = types.SimpleNamespace(hub=hub, cuda=types.SimpleNamespace(is_available=lambda: False))
    def get_model(name):
        assert name == "htdemucs_6s"
        with hub.tqdm(total=total, disable=False, unit="B") as reporter:
            reporter.update(1024)
            if fail:
                raise IOError("fixture download disconnected")
            reporter.update(3072)
    outputs = io.StringIO()
    modules = {"torch": torch, "torchaudio": types.ModuleType("torchaudio"), "soundfile": types.ModuleType("soundfile"),
               "demucs": types.ModuleType("demucs"), "demucs.pretrained": types.SimpleNamespace(get_model=get_model),
               "imageio_ffmpeg": types.SimpleNamespace(get_ffmpeg_exe=lambda: "fixture-decoder")}
    with mock.patch.dict(sys.modules, modules), mock.patch.dict("os.environ", {"TORCH_HOME": ""}), \
         mock.patch("subprocess.run"), mock.patch.object(sys, "argv", [str(checker), "--prepare-model"]), \
         mock.patch("time.monotonic", side_effect=[0.0, 0.3, 0.4, 0.8, 0.9, 1.0]), contextlib.redirect_stdout(outputs):
        try:
            runpy.run_path(str(checker), run_name="__main__")
        except IOError:
            assert fail
        else:
            assert not fail
    assert hub.tqdm is original_tqdm, "underlying loader restoration"
    events = [json.loads(line.split("=", 1)[1]) for line in outputs.getvalue().splitlines() if line.startswith("MONO_STEM_PROGRESS=")]
    assert events[0] == {"phase": "download", "downloadedBytes": 0, "totalBytes": total}
    assert any(e.get("downloadedBytes") == 1024 for e in events)
    if fail:
        assert all(e["phase"] == "download" for e in events), "failure must not report successful verification"
    else:
        assert events[-2] == {"phase": "download", "downloadedBytes": 4096, "totalBytes": total}
        assert events[-1] == {"phase": "verify"}

exercise(4096)
exercise(None)
exercise(4096, fail=True)
print("STEM_MODEL_ACTUAL_BYTES_UNKNOWN_TOTAL_ERROR_RESTORE_PASS")
