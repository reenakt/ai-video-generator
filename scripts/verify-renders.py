"""Check both rendered MP4s against the offline narration fixtures."""
import io
import json
import subprocess
import sys
import wave
from array import array
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TIMING = json.loads((ROOT / "src" / "timing.json").read_text())
FPS = 30
SAMPLE_RATE = 22050
SAMPLES_PER_FRAME = SAMPLE_RATE // FPS
WIDTH, HEIGHT = 135, 240
FRAME_BYTES = WIDTH * HEIGHT
THRESHOLD = 96


def run(binary, *arguments):
    executable = (ROOT / binary).resolve()
    return subprocess.check_output([executable, *map(str, arguments)], cwd=executable.parent)


def changed_pixels(video, before, after, top, bottom):
    first = video[before * FRAME_BYTES + top * WIDTH:before * FRAME_BYTES + bottom * WIDTH]
    second = video[after * FRAME_BYTES + top * WIDTH:after * FRAME_BYTES + bottom * WIDTH]
    assert len(first) == len(second) == (bottom - top) * WIDTH
    return sum(abs(left - right) > 18 for left, right in zip(first, second))


def verify(ffmpeg, ffprobe, name, middle):
    path = ROOT / "out" / f"{name}.mp4"
    streams = json.loads(run(ffprobe, "-v", "error", "-show_streams", "-of", "json", path))["streams"]
    picture = next(stream for stream in streams if stream["codec_type"] == "video")
    sound = next(stream for stream in streams if stream["codec_type"] == "audio")
    assert (picture["codec_name"], picture["width"], picture["height"], picture["avg_frame_rate"]) == (
        "h264", 1080, 1920, "30/1"
    )
    assert sound["codec_name"] == "aac"
    video = run(ffmpeg, "-v", "error", "-i", path, "-an", "-vf",
                f"scale={WIDTH}:{HEIGHT},format=gray", "-c:v", "rawvideo", "-f", "image2pipe", "-")
    wav = run(ffmpeg, "-v", "error", "-i", path, "-vn", "-ac", 1,
              "-ar", SAMPLE_RATE, "-c:a", "pcm_s16le", "-f", "wav", "-")
    with wave.open(io.BytesIO(wav), "rb") as track:
        audio = array("h", track.readframes(track.getnframes()))
    offset = 0
    checked = 0
    worst_delta = 0
    for scene_id in ("intro", middle, "comparison"):
        scene = TIMING[scene_id]
        with wave.open(str(ROOT / "public" / scene["audio"]), "rb") as fixture:
            source = array("h", fixture.readframes(fixture.getnframes()))
        for beat in scene["beats"]:
            start = beat["startFrame"]
            global_frame = offset + start
            local_sample = start * SAMPLES_PER_FRAME
            source_onset = next(
                sample for sample in range(local_sample, local_sample + SAMPLES_PER_FRAME)
                if abs(source[sample]) >= THRESHOLD
            )
            expected = offset * SAMPLES_PER_FRAME + source_onset
            rendered_onset = next(
                sample for sample in range(max(0, expected - 2 * SAMPLES_PER_FRAME),
                                           expected + 2 * SAMPLES_PER_FRAME)
                if abs(audio[sample]) >= THRESHOLD
            )
            worst_delta = max(worst_delta, abs(rendered_onset - expected))
            if global_frame > 0:
                assert changed_pixels(video, global_frame - 1, global_frame, 42, 178) > 70, beat
                assert changed_pixels(video, global_frame - 1, global_frame, 183, 218) > 70, beat
            end = offset + beat["endFrame"]
            assert changed_pixels(video, end - 1, end, 183, 218) > 70, beat
            for frame in range(global_frame + 1, end):
                assert changed_pixels(video, global_frame, frame, 183, 218) < 70, (beat, frame)
            checked += 1
        if scene_id == "comparison":
            comparison_start = offset
        offset += scene["durationInFrames"]
    assert len(video) == offset * FRAME_BYTES
    print(f"{name}: {offset // FPS}s, {checked} narration/caption/graphic cues, "
          f"comparison starts at {comparison_start / FPS:g}s, "
          f"maximum audio onset difference {1000 * worst_delta / SAMPLE_RATE:.1f}ms")
    return comparison_start


if __name__ == "__main__":
    ffmpeg, ffprobe = sys.argv[1:]
    original = verify(ffmpeg, ffprobe, "compound-interest", "growth")
    revised = verify(ffmpeg, ffprobe, "compound-interest-revised", "growthRevised")
    assert revised - original == 2 * FPS
