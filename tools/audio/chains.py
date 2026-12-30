"""Bygger kedjeljuden enbart ur en inspelning av en riktig discgolfkorg (Freesound 512684, CC0).

  python chains.py /tmp/audio-src
Skriver public/audio/chains.ogg (stereo) och src/audio/chainSprites.ts. Ingen syntes och ingen tonhöjdsändring:
varje träff behåller hela sin utklingning, och varianterna är skarvar mellan två riktiga träffar.
"""
import os, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt
from analyse import kw
from spectro import load, SR

SRC = sys.argv[1] if len(sys.argv) > 1 else "/tmp/audio-src"
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
db = lambda x: 10 ** (x / 20)

REC = sosfiltfilt(butter(2, 70, "high", fs=SR, output="sos"), load(os.path.join(SRC, "basket.ogg"), 2), axis=0)
BRIGHT = np.sqrt(np.convolve(sosfilt(butter(4, 4000, "high", fs=SR, output="sos"), REC.mean(1)) ** 2, np.ones(240) / 240, "same"))
# Kasten i inspelningen: ungefärlig start och hur länge bara kedjorna hörs (s).
THROWS = [(1.71, 2.45), (9.11, 2.9), (16.17, 2.7), (20.60, 2.9), (23.66, 2.9), (26.70, 2.9)]


def attack(t, before=.05, after=.06):
    """Exakt anslag nära tiden t: där diskanten växer snabbast."""
    a, b = int((t - before) * SR), int((t + after) * SR)
    e = np.log(BRIGHT[a:b] + 1e-4)
    return a + 96 + int(np.argmax(e[192:] - e[:-192]))


def take(start, dur, fade):
    """Klipper ut ett stycke med 3 ms förlöp och lång, mjuk uttoning."""
    x = REC[start - 144:start + int(dur * SR)].copy()
    x[:96] *= np.linspace(0, 1, 96)[:, None]
    k = int(min(fade, dur * .6) * SR)
    x[-k:] *= (np.cos(np.linspace(0, np.pi / 2, k)) ** 2)[:, None]
    return x


def level(x):
    """Högsta hörselvägda nivå över 100 ms, dB."""
    p = np.convolve((kw(x.mean(1)) ** 2), np.ones(4800) / 4800)
    return 10 * np.log10(p.max() + 1e-12)


def normal(x, target):
    x = x * db(target - level(x))
    return x * min(1, .97 / np.abs(x).max())


def shelf(x, gain):
    """Mjuk diskantsänkning över cirka 5 kHz."""
    low = sosfiltfilt(butter(1, 5000, "low", fs=SR, output="sos"), x, axis=0)
    return low + (x - low) * db(gain)


def splice(a, b, at):
    """Början av kast a, fortsättningen av kast b. Skarven göms i ett anslag i b."""
    j = int(at * SR)
    w = int(.12 * SR)
    e = BRIGHT[ATTACKS[b] + j - w:ATTACKS[b] + j + w]
    d = np.log(e[192:] + 1e-4) - np.log(e[:-192] + 1e-4)
    j += int(np.argmax(d)) - w
    x, y = HITS[a].copy(), HITS[b]
    n = 480
    out = y.copy()
    f = np.linspace(0, 1, n)[:, None]
    out[:j] = x[:j]
    out[j:j + n] = x[j:j + n] * np.sqrt(1 - f) + y[j:j + n] * np.sqrt(f)
    return out


def ticks(lo, hi, rise, gap):
    """Anslag i utklingningarna, lo-hi sekunder efter träffen."""
    out = []
    for s, (_, dur) in zip(ATTACKS, THROWS):
        e = 20 * np.log10(BRIGHT[s:s + int(min(hi, dur) * SR)] + 1e-6)
        i = int(lo * SR)
        while i < len(e) - 480:
            if e[i + 240] - e[i - 240] > rise and e[i + 240] > -52:
                j = i - 240 + int(np.argmax(np.diff(e[i - 240:i + 480:24]))) * 24
                out.append(s + j)
                i += int(gap * SR)
            i += 48
    return out


ATTACKS = [attack(t) for t, _ in THROWS]
HITS = [normal(take(a, d, 1.0), -15) for a, (_, d) in zip(ATTACKS, THROWS)]


def build():
    mixed = [splice(a, b, t) for a, b, t in ((0, 4, .33), (1, 5, .48), (3, 1, .40), (4, 2, .45), (5, 3, .47), (2, 4, .62))]
    hard = HITS + mixed
    soft = [take(i, 1.3, .7) for i in ticks(.42, 1.4, 9, .3)]
    few = [take(i, .30, .15) for i in ticks(.5, 1.6, 8, .2)]
    link = [take(i, .16, .1) for i in ticks(1.2, 2.7, 10, .16)]
    return {
        "hard": [normal(x, -15) for x in hard],
        # Lugnare kast slår länkarna mot varandra med mindre diskant.
        "medium": [normal(shelf(x, -3), -15) for x in hard],
        "soft": [normal(shelf(x, -3), -19) for x in soft[:10]],
        "few": [normal(x, -21) for x in few[:14]],
        "link": [normal(x, -24) for x in link[:16]],
    }


def main():
    gap = np.zeros((int(.05 * SR), 2))
    parts, pos, table = [gap], len(gap), {}
    for name, xs in build().items():
        table[name] = []
        for x in xs:
            table[name] += [round(pos / SR, 4), round(len(x) / SR, 4)]
            parts += [x, gap]
            pos += len(x) + len(gap)
        print(name, len(xs))
    out = os.path.join(ROOT, "public", "audio", "chains.ogg")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "libopus", "-b:a", "144k",
                    "-vbr", "on", "-application", "audio", "-map_metadata", "-1", out], input=np.concatenate(parts).astype(np.float32).tobytes(), check=True)
    body = ",\n".join(f"  {n}: [{', '.join(f'{v:g}' for v in t)}]" for n, t in table.items())
    with open(os.path.join(ROOT, "src", "audio", "chainSprites.ts"), "w") as fh:
        fh.write("/** Genererad av tools/audio/chains.py. Växlande start och längd i sekunder i chains.ogg. */\n"
                 f"export const CHAINS = {{\n{body},\n}} as const;\n")
    print(round(pos / SR, 1), "s", os.path.getsize(out), "byte")


if __name__ == "__main__":
    main()
