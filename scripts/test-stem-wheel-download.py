"""Real local HTTP requests, using only synthetic non-audio fixture bytes."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import tempfile
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

repo = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("wheel_downloader", repo / "plugins/stem-separation/source/backend/download_wheels.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
chunk = 65536
body = bytes(range(251)) * 2500
hash_ = hashlib.sha256(body).hexdigest()
name = "torch-2.5.1+cu124-cp312-cp312-win_amd64.whl"
lock = threading.Lock()
requests = []
active = max_active = 0
fail_at = None
no_ranges = False

class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def do_GET(self):
        global active, max_active
        range_ = self.headers.get("Range")
        with lock:
            requests.append(range_)
            active += 1
            max_active = max(max_active, active)
        try:
            if range_ and not no_ranges:
                start, end = map(int, re.fullmatch(r"bytes=(\d+)-(\d+)", range_).groups())
                if start == fail_at:
                    self.send_error(503)
                    return
                data = body[start:end+1]
                self.send_response(206)
                self.send_header("Content-Range", f"bytes {start}-{end}/{len(body)}")
            else:
                data = body
                self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            # Give parallel fixture requests a chance to overlap.
            if len(data) > 1:
                time.sleep(0.03)
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            with lock:
                active -= 1

server = ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/fixture"
def fetch(url, headers=None):
    return urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=5)

base = (repo / ".tmp").resolve()
assert base.parent == repo.resolve()
base.mkdir(exist_ok=True)
try:
    with tempfile.TemporaryDirectory(prefix="stem-wheel-fixture-", dir=base) as tmp:
        root = Path(tmp).resolve()
        assert root.parent == base and root.name.startswith("stem-wheel-fixture-")
        events = []
        def report(**event):
            events.append(event)
        def download(wheel_name=name, digest=hash_, workers=8):
            # Only the injectable test transport talks to localhost. The real
            # transport independently rejects every non-official source URL.
            return module.download_wheel(root, "torch", (wheel_name, url, digest), fetch=fetch, report=report, chunk_size=chunk, workers=workers)
        fail_at = chunk
        # One worker commits chunk zero before a deliberately failed chunk one.
        # Keep the genuine checkpoint; no partial bytes are advertised as done.
        original_sleep = time.sleep
        with patch.object(module.time, 'sleep', side_effect=lambda seconds: original_sleep(min(seconds,0.03))):
            try:
                download(workers=1)
            except RuntimeError as error:
                assert "range" in str(error), error
            else:
                raise AssertionError("Expected interrupted download")
        resume = json.loads((root/(name+".resume.json")).read_text())
        assert resume["complete"] == [0], resume
        assert not (root/name).exists()
        requests.clear(); events.clear(); max_active = 0; fail_at = None
        target = download()
        assert target.read_bytes() == body
        assert requests[0] == "bytes=0-0" and f"bytes=0-{chunk-1}" not in requests, requests
        assert max_active > 1, max_active
        assert events[0]["downloadedBytes"] == chunk
        assert any(e.get("downloadedBytes") == len(body) and e.get("totalBytes") == len(body) for e in events)
        assert events[-1] == {"phase":"verify", "package":"torch", "cached":False}
        assert not (root/(name+".part")).exists() and not (root/(name+".resume.json")).exists()
        requests.clear(); events.clear()
        assert download() == target and not requests and events == [{"phase":"verify", "package":"torch", "cached":True}]
        # Bad digest must never install an unverified file and must discard the
        # matching incomplete cache rather than treating its bytes as reliable.
        bad_name = name.replace("cp312", "cp311")
        try:
            download(bad_name, "0"*64)
        except RuntimeError as error:
            assert "SHA-256" in str(error), error
        else:
            raise AssertionError("Bad hash accepted")
        assert not (root/bad_name).exists() and not (root/(bad_name+".part")).exists()
        no_ranges = True
        fallback = name.replace("cu124", "cu121")
        assert download(fallback).read_bytes() == body
        assert module.official_url("https://download-r2.pytorch.org/whl/wheel.whl#sha256=abc") == "https://download-r2.pytorch.org/whl/wheel.whl"
        try:
            module.official_url("https://evil.invalid/wheel.whl")
        except ValueError:
            pass
        else:
            raise AssertionError("Unofficial host accepted")
finally:
    server.shutdown()
    server.server_close()
print("STEM_WHEEL_PARALLEL_RANGE_RESUME_HASH_CACHE_SINGLE_STREAM_PASS")
