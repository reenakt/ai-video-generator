"""Generate offline narration fixtures with eSpeak or a macOS system voice."""
import argparse
import io
import json
import subprocess
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public" / "fixtures"
FPS = 30
SAMPLE_RATE = 22050
SAMPLES_PER_FRAME = SAMPLE_RATE // FPS
SILENCE_THRESHOLD = 96


def synthesize(speech, voice, rate):
    if voice:
        with tempfile.TemporaryDirectory() as temp:
            aiff = Path(temp) / "speech.aiff"
            output = Path(temp) / "speech.wav"
            subprocess.run(["say", "-v", voice, "-r", str(rate), "-o", aiff, speech], check=True)
            subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@22050", aiff, output], check=True)
            wav = output.read_bytes()
    else:
        wav = subprocess.check_output(
            ["node", ROOT / "scripts" / "speak.cjs", speech], cwd=ROOT
        )
    with wave.open(io.BytesIO(wav), "rb") as track:
        assert (track.getnchannels(), track.getsampwidth(), track.getframerate()) == (1, 2, SAMPLE_RATE)
        data = track.readframes(track.getnframes())
    active = [
        index // 2
        for index in range(0, len(data), 2)
        if abs(int.from_bytes(data[index:index + 2], "little", signed=True)) >= SILENCE_THRESHOLD
    ]
    if not active:
        raise ValueError(f"No speech detected for {speech!r}")
    return data, active[0], active[-1] + 1


def make_scene(scene_id, beats, voice, rate):
    timeline = []
    offset = 0
    with wave.open(str(OUTPUT / f"{scene_id}.wav"), "wb") as track:
        track.setparams((1, 2, SAMPLE_RATE, 0, "NONE", "not compressed"))
        for beat in beats:
            data, first, last = synthesize(beat["speech"], voice, rate)
            samples = beat["seconds"] * SAMPLE_RATE
            if len(data) > samples * 2:
                raise ValueError(f"{scene_id}/{beat['cue']} exceeds its slot")
            timeline.append({
                "cue": beat["cue"],
                "caption": beat["caption"],
                "startFrame": (offset + first) // SAMPLES_PER_FRAME,
                "endFrame": (offset + last + SAMPLES_PER_FRAME - 1) // SAMPLES_PER_FRAME,
            })
            track.writeframes(data + bytes(samples * 2 - len(data)))
            offset += samples

    return {"audio": f"fixtures/{scene_id}.wav", "durationInFrames": offset // SAMPLES_PER_FRAME, "beats": timeline}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--voice", help="Use this installed macOS voice instead of eSpeak")
    parser.add_argument("--rate", type=int, default=160, help="macOS speech rate in words per minute")
    parser.add_argument("scenes", nargs="*", help="Scene IDs to regenerate. Defaults to all scenes.")
    args = parser.parse_args()
    scene_data = json.loads((ROOT / "scripts" / "narration.json").read_text())
    unknown = set(args.scenes) - scene_data.keys()
    if unknown:
        parser.error("unknown scenes: " + ", ".join(sorted(unknown)))

    OUTPUT.mkdir(parents=True, exist_ok=True)
    manifest = ROOT / "src" / "timing.json"
    timing = json.loads(manifest.read_text()) if args.scenes and manifest.exists() else {}
    for name in args.scenes or scene_data:
        timing[name] = make_scene(name, scene_data[name], args.voice, args.rate)
    manifest.write_text(json.dumps(timing, indent=2) + "\n")
