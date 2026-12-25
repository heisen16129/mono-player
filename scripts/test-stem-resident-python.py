"""Exercise the actual installed offline model in the resident stdin protocol."""
import json
from pathlib import Path
import queue
import subprocess
import sys
import threading
import uuid

SOURCE = Path(__file__).resolve().parents[1] / "plugins" / "stem-separation" / "source" / "backend"
worker = (SOURCE / "worker.py").read_text(encoding="utf-8")
jobs = (SOURCE / "jobs.py").read_text(encoding="utf-8")
script = ("worker_source = " + json.dumps(worker, ensure_ascii=False) + "\n" + jobs).encode("utf-8")
loader = 'import sys;n=int(sys.stdin.buffer.readline());code=sys.stdin.buffer.read(n);exec(compile(code,"<mono-stem-resident>","exec"))'
child = subprocess.Popen([sys.executable, "-I", "-B", "-u", "-c", loader, "--persistent"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
messages = queue.Queue()
errors = []
threading.Thread(target=lambda: [messages.put(line) for line in child.stdout], daemon=True).start()
threading.Thread(target=lambda: [errors.append(line) for line in child.stderr], daemon=True).start()


def preload():
    identifier = str(uuid.uuid4())
    child.stdin.write((json.dumps({"requestId": identifier, "action": "preload", "device": "cpu"}) + "\n").encode())
    child.stdin.flush()
    stages = []
    while True:
        event = json.loads(messages.get(timeout=90))
        assert event["requestId"] == identifier, event
        if event["stage"] == "error": raise AssertionError(event["message"])
        stages.append(event["stage"])
        if event["stage"] == "preloaded": return stages


try:
    child.stdin.write((str(len(script)) + "\n").encode() + script)
    child.stdin.flush()
    assert preload() == ["loading", "preloaded"]
    assert child.poll() is None
    assert preload() == ["preloaded"], "same interpreter must not load model again"
    assert child.poll() is None
    child.stdin.close()
    assert child.wait(timeout=20) == 0, b"".join(errors).decode(errors="replace")
    print("ACTUAL_LOCAL_DEMUCS_MODEL_PRELOADED_ONCE_AND_REUSED_PASS")
finally:
    if child.poll() is None:
        child.kill()
        child.wait()
