"""Local synthetic fixtures only; never reads the user's songs or starts a download."""
import contextlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import uuid
from unittest.mock import patch

REPO = Path(__file__).resolve().parents[1]
BACKEND = REPO / "plugins" / "stem-separation" / "source" / "backend"
UI = BACKEND.parent / "ui"
# Exercise the real cache manager with fixture outputs instead of running inference.
fixture_worker = """
from pathlib import Path
def run(request):
    assert request['model'] == 'htdemucs_6s', 'both jobs use the one local six-stem model'
    output = Path(request['outputDir'])
    emit('separating', progress=25, device='cpu')
    (output / 'vocals.wav').write_bytes(bytes(128))
    (output / 'accompaniment.wav').write_bytes(bytes(128))
    emit('done', progress=100)
"""
namespace = {"__name__": "fixture", "worker_source": fixture_worker}
exec(compile((BACKEND / "jobs.py").read_text(encoding="utf-8"), "jobs.py", "exec"), namespace)
assert namespace["STREAM_FRAME_BYTES"] == 7 * 2 * 4
worker_scope={"__name__":"fixture"}
exec(compile((BACKEND / "worker.py").read_text(encoding="utf-8"),"worker.py","exec"),worker_scope)
assert worker_scope["MIX_TRACKS"]==("drums","bass","guitar","piano","other","lead_vocals","backing_vocals")


def invoke(request):
    output = io.StringIO()
    with contextlib.redirect_stdout(output):
        namespace["dispatch"](request)
    return [json.loads(line) for line in output.getvalue().splitlines()]


with tempfile.TemporaryDirectory(prefix="stem-python-fixture-", dir=REPO / ".tmp") as stage:
    home = Path(stage)
    root = home / "host-data" / "plugin-data" / "org.mono.stem-separation" / "output"
    source = home / "fixture.wav"
    source.write_bytes(b"synthetic fixture only")
    with patch.dict(os.environ, {"MONO_PLUGIN_DATA_DIR": str(root.parent)}):
        id1 = str(uuid.uuid4())
        request = {"action": "run", "source": str(source), "id": id1, "device": "cpu"}
        events = invoke(request)
        assert [event["stage"] for event in events] == ["loading", "separating", "done"]
        output = events[-1]
        assert Path(output["vocalsPath"]).is_file() and Path(output["accompanimentPath"]).is_file()
        assert invoke({**request, "id": str(uuid.uuid4())})[-1]["reused"] is True
        assert invoke({"action":"cache","source":str(source)})[-1]["result"]["vocalsPath"]==output["vocalsPath"]
        invoke({"action":"cleanup","id":id1})
        assert Path(output["vocalsPath"]).is_file(), "ready export must not be removed"
        incomplete = str(uuid.uuid4())
        parent = Path(output["vocalsPath"]).parent.parent
        partial = parent / incomplete
        partial.mkdir()
        (partial / "partial.wav").write_bytes(b"incomplete")
        invoke({"action": "cleanup", "id": incomplete})
        assert not partial.exists() and source.exists() and Path(output["vocalsPath"]).exists()
        source.write_bytes(b"replacement fixture")
        assert invoke({"action": "cache", "source": str(source)})[-1]["result"] is None
    # Verify the exact Windows native fallback obtains Unicode output, no PowerShell.
    if os.name == "nt":
        shell = os.environ["ComSpec"]
        result = subprocess.run([shell, "/d", "/u", "/c", "set", "USERPROFILE"], capture_output=True, check=True)
        assert result.stdout.decode("utf-16le").startswith("USERPROFILE=")
        cmd_dir = home / "new directory & test"
        for dir_name in ("tools", "temp"):
            env = {**os.environ, "MONO_STEM_DIR": '"' + str(cmd_dir / dir_name) + '"'}
            subprocess.run([shell, "/d", "/v:off", "/c", "mkdir", "%MONO_STEM_DIR%"], env=env, check=True, capture_output=True)
            # A repeated mkdir may fail because the directory exists; a cd verifies it.
            subprocess.run([shell, "/d", "/v:off", "/c", "cd", "/d", "%MONO_STEM_DIR%"], env=env, check=True, capture_output=True)
        assert (cmd_dir / "tools").is_dir() and (cmd_dir / "temp").is_dir()
print("STEM_PYTHON_CACHE_COMMIT_REUSE_CLEANUP_AND_NATIVE_CMD_PASS")
