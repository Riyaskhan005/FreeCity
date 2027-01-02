"""Generate crisp weapon, cash, siren, and arrest WAV effects for FreeCity.

Uses Python's built-in wave/math/random/struct modules so it runs anywhere
without external dependencies (and can optionally delegate to `earshot` CLI
if `--earshot` is passed and `earshot` is installed).
"""
import argparse
import math
import os
import random
import shutil
import struct
import subprocess
import wave

SR = 22050
OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "main", "sounds"))


def write_wav(filename: str, samples: list[float]) -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, filename)
    peak = max((abs(x) for x in samples), default=1.0)
    scale = 0.92 / peak if peak > 0.92 else 1.0
    pcm = bytearray()
    for s in samples:
        v = max(-1.0, min(1.0, s * scale))
        pcm += struct.pack("<h", int(v * 32767))
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm)
    print(f"wrote {filename} ({len(samples)/SR:.2f}s)")


def lpf(samples: list[float], cutoff_hz: float) -> list[float]:
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / SR
    a = dt / (rc + dt)
    out = []
    y = 0.0
    for x in samples:
        y += a * (x - y)
        out.append(y)
    return out


def hpf(samples: list[float], cutoff_hz: float) -> list[float]:
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / SR
    a = rc / (rc + dt)
    out = []
    y = 0.0
    px = 0.0
    for x in samples:
        y = a * (y + x - px)
        px = x
        out.append(y)
    return out


def make_gunshot(dur: float, f0: float, f1: float, body_decay: float, tail_decay: float,
                 crack_gain: float, bass_gain: float, cutoff: float, seed: int, extra_pump: bool = False) -> list[float]:
    rng = random.Random(seed)
    n = int(SR * dur)
    raw = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        freq = f1 + (f0 - f1) * math.exp(-t * 48.0)
        phase += 2.0 * math.pi * freq / SR
        thump = math.sin(phase) * math.exp(-t * body_decay) * bass_gain
        crack = (rng.uniform(-1.0, 1.0) * math.exp(-t * 55.0)) * crack_gain
        tail = (rng.uniform(-1.0, 1.0) * math.exp(-t * tail_decay)) * 0.45
        if extra_pump and 0.24 <= t <= 0.40:
            pt = t - 0.24
            pump_env = math.sin(math.pi * pt / 0.16)
            tail += rng.uniform(-0.35, 0.35) * pump_env * 0.5
        raw.append(math.tanh((thump + crack + tail) * 1.6))
    return lpf(raw, cutoff)


def make_melee(seed: int = 7) -> list[float]:
    rng = random.Random(seed)
    n = int(SR * 0.28)
    raw = []
    for i in range(n):
        t = i / SR
        env = math.sin(min(1.0, t / 0.18) * math.pi) ** 1.5
        whoosh = rng.uniform(-1.0, 1.0) * env * 0.55
        impact = math.sin(2 * math.pi * 110 * t) * math.exp(-max(0.0, t - 0.08) * 32.0) * (0.7 if t > 0.08 else 0.0)
        raw.append(whoosh + impact)
    return lpf(raw, 2800.0)


def make_cash() -> list[float]:
    n = int(SR * 0.38)
    out = []
    for i in range(n):
        t = i / SR
        s1 = math.sin(2 * math.pi * 1318.5 * t) * math.exp(-t * 14.0) * 0.45
        s2 = math.sin(2 * math.pi * 1975.5 * max(0.0, t - 0.07)) * math.exp(-max(0.0, t - 0.07) * 11.0) * (0.55 if t >= 0.07 else 0.0)
        out.append(s1 + s2)
    return out


def make_siren() -> list[float]:
    n = int(SR * 0.90)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        freq = 720.0 + 260.0 * math.sin(2 * math.pi * 2.2 * t)
        phase += 2 * math.pi * freq / SR
        env = min(1.0, t / 0.05) * min(1.0, (0.90 - t) / 0.08)
        sig = (math.sin(phase) + 0.25 * math.sin(2 * phase)) * 0.5 * env
        out.append(sig)
    return lpf(out, 2400.0)


def make_busted() -> list[float]:
    n = int(SR * 0.85)
    out = []
    for i in range(n):
        t = i / SR
        f = 185.0 if t < 0.28 else 138.0
        env = math.exp(-(t if t < 0.28 else t - 0.28) * 5.0)
        sig = (math.sin(2 * math.pi * f * t) + 0.4 * math.sin(2 * math.pi * (f * 1.5) * t)) * env * 0.65
        out.append(sig)
    return lpf(out, 1400.0)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--earshot", action="store_true", help="Use earshot CLI when available")
    args = ap.parse_args()

    if args.earshot and shutil.which("earshot"):
        specs = [
            ("sfx_pistol.wav", "a sharp 9mm pistol gunshot"),
            ("sfx_deagle.wav", "a heavy magnum handgun gunshot"),
            ("sfx_smg.wav", "a tight submachine gun shot"),
            ("sfx_shotgun.wav", "a heavy pump shotgun blast"),
            ("sfx_rifle.wav", "a crisp assault rifle gunshot"),
            ("sfx_sniper.wav", "a loud sniper rifle crack with echo"),
            ("sfx_melee.wav", "a fast stick whoosh swing"),
            ("sfx_cash.wav", "a coin pickup chime"),
            ("sfx_siren.wav", "a short police siren yelp"),
            ("sfx_busted.wav", "a low dramatic game fail thud"),
        ]
        for fname, want in specs:
            subprocess.run(["earshot", "make", want, "-o", os.path.join(OUT_DIR, fname)], check=False)
        return

    write_wav("sfx_pistol.wav", make_gunshot(0.32, 260, 75, 24, 15, 1.15, 0.75, 5800, 11))
    write_wav("sfx_deagle.wav", make_gunshot(0.45, 210, 52, 16, 11, 1.30, 1.05, 4800, 22))
    write_wav("sfx_smg.wav", make_gunshot(0.22, 310, 95, 32, 22, 1.05, 0.55, 6400, 33))
    write_wav("sfx_shotgun.wav", make_gunshot(0.62, 165, 40, 12, 8.5, 1.45, 1.25, 3900, 44, extra_pump=True))
    write_wav("sfx_rifle.wav", make_gunshot(0.38, 230, 62, 20, 13, 1.25, 0.85, 5400, 55))
    write_wav("sfx_sniper.wav", make_gunshot(0.85, 190, 42, 13, 5.2, 1.50, 1.20, 5200, 66))
    write_wav("sfx_melee.wav", make_melee(77))
    write_wav("sfx_cash.wav", make_cash())
    write_wav("sfx_siren.wav", make_siren())
    write_wav("sfx_busted.wav", make_busted())


if __name__ == "__main__":
    main()
