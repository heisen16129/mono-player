"""Create disposable non-music numerical fixtures, test Rust cached-only decodes."""
import os,sys,subprocess,tempfile,wave
from pathlib import Path
import array
import imageio_ffmpeg
repo=Path(__file__).resolve().parents[1]
base=(repo/".tmp").resolve();assert base.parent==repo.resolve();base.mkdir(exist_ok=True)
root=Path(sys.argv[1]).resolve();assert root.parent==base and root.name.startswith("mono-pcm-prefix-") and root.is_dir()
wav=root/"numeric.wav";pattern=array.array("h",[(i%2000)-1000 if i%2==0 else 1000-(i%2000) for i in range(44100*2)])
with wave.open(str(wav),"wb") as f:
 f.setnchannels(2);f.setsampwidth(2);f.setframerate(44100);f.writeframes(pattern.tobytes()*24)
mp3=root/"numeric.mp3";flac=root/"numeric.flac";encoder=imageio_ffmpeg.get_ffmpeg_exe()
for path,opt in [(mp3,["-b:a","128k"]),(flac,[])]:subprocess.run([encoder,"-nostdin","-v","error","-i",str(wav),*opt,str(path)],check=True,timeout=30)
print("SYNTHETIC_COMPRESSED_FIXTURES_READY")
