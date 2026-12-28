"""Ritar spektrogram + envelopp för granskning: python spectro.py ut.png fil1 [fil2 ...]"""
import subprocess, sys, os
import numpy as np
from PIL import Image, ImageDraw

SR = 48000


def load(path, ch=1):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", str(ch), "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    return x if ch == 1 else x.reshape(-1, ch)


def panel(x, name, w=460, h=230, fmax=20000, rng=80):
    n = 1024
    hop = max(1, (len(x) + n) // w)
    x = np.concatenate([np.zeros(n // 2), x, np.zeros(n)])
    win = np.hanning(n)
    cols = [np.abs(np.fft.rfft(x[i:i + n] * win)) for i in range(0, max(1, len(x) - n), hop)][:w]
    s = 20 * np.log10(np.array(cols).T / (win.sum() / 2) + 1e-9)
    s = s[: int(fmax / SR * n)]
    top = s.max()
    v = np.clip((s - top + rng) / rng, 0, 1)[::-1]
    rgb = np.stack([np.clip(v * 2.2 - .5, 0, 1), np.clip(v * 2 - 1, 0, 1) + .25 * v, np.clip(np.sin(v * 3.1) * .8, 0, 1)], -1)
    img = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR)
    out = Image.new("RGB", (w, h + 60), "white")
    out.paste(img, (0, 14))
    d = ImageDraw.Draw(out)
    pk = 20 * np.log10(np.abs(x).max() + 1e-9)
    d.text((2, 1), f"{name[:44]} {(len(x) - 1.5 * n) / SR:.2f}s pk{pk:.1f}", fill="black")
    for k in range(0, int(fmax / 1000), 5):
        y = 14 + h - k * 1000 / fmax * h
        d.line([(0, y), (5, y)], fill="white")
        d.text((7, y - 11), f"{k}k", fill="white")
    step = max(1, len(x) // w)
    for i in range(w):
        a = np.abs(x[i * step:(i + 1) * step]).max(initial=0)
        db = np.clip((20 * np.log10(a + 1e-9) + 60) / 60, 0, 1)
        d.line([(i, h + 59), (i, h + 59 - db * 43)], fill="#336")
    return out


if __name__ == "__main__":
    ps = [panel(load(f), os.path.basename(f)) for f in sys.argv[2:]]
    c = min(3, len(ps))
    rows = (len(ps) + c - 1) // c
    W, H = ps[0].size
    sheet = Image.new("RGB", (c * (W + 6), rows * (H + 4)), "white")
    for i, p in enumerate(ps):
        sheet.paste(p, ((i % c) * (W + 6), (i // c) * (H + 4)))
    sheet.save(sys.argv[1])
