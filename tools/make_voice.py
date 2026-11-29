"""Builds the website that GitHub Pages serves.

Copies the app files and makes a voice file (audio/<번호>.mp3) for every English
sentence in sentences.txt with the Kokoro "af_heart" voice. A voice file is made
again only when its sentence changes; unchanged ones come from the cache folder.

Run by .github/workflows/deploy.yml on every change. By hand:
    python tools/make_voice.py --repo . --out _site --cache .tts-cache --model .kokoro
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import time

import numpy as np
import soundfile as sf

VOICE = "af_heart"
SPEED = 0.95
LANG = "en-us"
TARGET_RMS_DB = -14.6   # speech level, about -16 LUFS: loud enough for a phone speaker
CEILING = 0.79          # peak limit (about -2 dBFS) so MP3 decoding never clips
LEAD_S = 0.15           # silence before speech, so phone speakers don't cut the first word
TAIL_S = 0.30
MP3_LEVEL = 0.6         # libsndfile compression level: 0.6 = 64 kbps at 24 kHz
RECIPE = "kokoro-v1.0|%s|%s|rms%s|ceil%s|mp3-%s|1" % (VOICE, SPEED, TARGET_RMS_DB, CEILING, MP3_LEVEL)

ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
SITE_FILES = ["index.html", "sw.js", "sentences.txt", "manifest.webmanifest"]
SITE_DIRS = ["icons", "fonts"]


def read_sentences(path):
    """Same rules as the app: '번호 | 한국어 | English'. Returns {번호: English}; the first line with a number wins."""
    found = {}
    with open(path, encoding="utf-8-sig") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line[0] == "#" or line[:2] in ("==", "--"):
                continue
            parts = [p.strip() for p in re.split(r"[|｜]", line)]
            if len(parts) < 3:
                continue
            head = re.sub(r"\s+", "", parts[0])
            if head[:1] in ("?", "？"):
                head = head[1:]
            sid = head.lower()
            en = " | ".join(parts[2:]).strip()
            if ID_RE.match(sid) and parts[1] and en and sid not in found:
                found[sid] = en
    return found


def speech_text(en):
    # Kokoro reads "IV" as the Roman numeral four; "I-V" gives the natural "eye-VEE".
    return re.sub(r"\bIV\b", "I-V", en)


def peak_limit(x, sr, ceiling=CEILING, look_ms=3.0):
    """Look-ahead limiter: lowers the level smoothly around peaks above the ceiling."""
    w = max(1, int(sr * look_ms / 1000))
    a = np.abs(x)
    env = a.copy()
    for s in range(1, w + 1):
        np.maximum(env[s:], a[:-s], out=env[s:])
        np.maximum(env[:-s], a[s:], out=env[:-s])
    target = np.minimum(1.0, ceiling / np.maximum(env, 1e-9))
    gain = np.convolve(target, np.ones(w) / w, mode="same")
    return (x * gain).astype(np.float32)


def tidy(samples, sr):
    x = np.asarray(samples, dtype=np.float32)
    frame = int(sr * 0.01)
    n = len(x) // frame
    if n:
        e = np.sqrt(np.mean(x[: n * frame].reshape(n, frame) ** 2, axis=1) + 1e-12)
        voiced = np.where(20 * np.log10(e) > -45)[0]
        if len(voiced):
            start = max(voiced[0] * frame - int(sr * 0.03), 0)
            end = min((voiced[-1] + 1) * frame + int(sr * 0.08), len(x))
            x = x[start:end]
    n = len(x) // frame
    fr = x[: n * frame].reshape(n, frame) if n else x.reshape(1, -1)
    fe = np.sqrt(np.mean(fr ** 2, axis=1) + 1e-12)
    loud = fr[20 * np.log10(fe) > -40]
    level = np.sqrt(np.mean(loud ** 2) + 1e-12) if len(loud) else np.sqrt(np.mean(x ** 2) + 1e-12)
    x = x * (10 ** (TARGET_RMS_DB / 20) / level)
    x = peak_limit(x, sr)
    f = min(int(sr * 0.008), len(x) // 2)
    if f:
        x[:f] *= np.linspace(0, 1, f, dtype=np.float32)
        x[-f:] *= np.linspace(1, 0, f, dtype=np.float32)
    return np.concatenate([np.zeros(int(sr * LEAD_S), np.float32), x, np.zeros(int(sr * TAIL_S), np.float32)])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=".")
    ap.add_argument("--out", default="_site")
    ap.add_argument("--cache", default=".tts-cache")
    ap.add_argument("--model", default=".kokoro")
    args = ap.parse_args()

    sentences = read_sentences(os.path.join(args.repo, "sentences.txt"))
    if not sentences:
        sys.exit("sentences.txt에서 '번호 | 한국어 | English' 줄을 찾지 못했어요.")

    shutil.rmtree(args.out, ignore_errors=True)
    os.makedirs(os.path.join(args.out, "audio"))
    for name in SITE_FILES:
        shutil.copy2(os.path.join(args.repo, name), os.path.join(args.out, name))
    for name in SITE_DIRS:
        shutil.copytree(os.path.join(args.repo, name), os.path.join(args.out, name))
    os.makedirs(args.cache, exist_ok=True)

    plan = []
    for sid, en in sentences.items():
        text = speech_text(en)
        key = hashlib.sha1((RECIPE + "\n" + text).encode("utf-8")).hexdigest()[:16]
        plan.append((sid, en, text, key, os.path.join(args.cache, key + ".mp3")))
    todo = [p for p in plan if not os.path.exists(p[4])]
    print("문장 %d개, 새로 만들 음성 %d개" % (len(plan), len(todo)), flush=True)

    if todo:
        from kokoro_onnx import Kokoro
        tts = Kokoro(os.path.join(args.model, "kokoro-v1.0.onnx"), os.path.join(args.model, "voices-v1.0.bin"))
        t0 = time.time()
        for i, (sid, en, text, key, path) in enumerate(todo, 1):
            samples, sr = tts.create(text, voice=VOICE, speed=SPEED, lang=LANG)
            y = tidy(samples, sr)
            tmp = path + ".part"
            sf.write(tmp, y, sr, format="MP3", bitrate_mode="CONSTANT", compression_level=MP3_LEVEL)
            os.replace(tmp, path)
            print("[%d/%d] %s (%.1fs) %s" % (i, len(todo), sid, len(y) / sr, en), flush=True)
        print("음성 만들기 %.0f초" % (time.time() - t0), flush=True)

    items = {}
    for sid, en, text, key, path in plan:
        dest = os.path.join(args.out, "audio", sid + ".mp3")
        shutil.copyfile(path, dest)
        items[sid] = {"file": sid + ".mp3", "v": key[:12], "s": os.path.getsize(dest)}
    with open(os.path.join(args.out, "audio", "index.json"), "w", encoding="utf-8") as fh:
        json.dump({"voice": VOICE, "items": items}, fh, ensure_ascii=False, separators=(",", ":"))

    # Drop cached voice files no sentence uses any more, so the cache stays small.
    keep = {p[3] + ".mp3" for p in plan}
    for name in os.listdir(args.cache):
        if name.endswith(".mp3") and name not in keep:
            os.remove(os.path.join(args.cache, name))
    print("완료: 음성 파일 %d개" % len(items), flush=True)


if __name__ == "__main__":
    main()
