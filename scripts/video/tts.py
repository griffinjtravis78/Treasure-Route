"""Narration for a course video: one WAV per segment (Kokoro, voice af_heart) and durations.json.
Usage: python3 scripts/video/tts.py <course>"""
import importlib, json, os, sys
import soundfile as sf
from kokoro_onnx import Kokoro

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
name = sys.argv[1]
c = importlib.import_module('courses.' + name)
work = f'/home/claude/video/{name}'; os.makedirs(work, exist_ok=True)
k = Kokoro('/home/claude/tts/kokoro-v1.0.onnx', '/home/claude/tts/voices-v1.0.bin')
dur = {}
for sid, _, _, text in c.SEGMENTS:
    audio, rate = k.create(text, voice='af_heart', speed=1.0, lang='en-us')
    sf.write(f'{work}/{sid}.wav', audio, rate)
    dur[sid] = round(len(audio) / rate, 2)
json.dump(dur, open(f'{work}/durations.json', 'w'), indent=1)
print(name, round(sum(dur.values()), 1), 'seconds of narration')
