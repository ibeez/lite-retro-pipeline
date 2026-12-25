#!/usr/bin/env python3
"""
Lite Retro Pipeline — Procedural Reel Scorer (tools/score.py)
Pure numpy + wave + ffmpeg (zero scipy). 44.1kHz stereo, seamless loop by default.

Default bed: sparse lower-register duo (walking plucked upright bass + syncopated
left-hand upright piano vamp), leaving the upper register open for crisp,
frame-locked percussive eye-cue hits.

Quick usage:
    import sys
    sys.path.insert(0, "tools")
    from score import Score, F_LYDIAN

    s = Score(duration=10.0, bpm=120, loop=True)
    s.peanuts_bed()                              # warm bass + LH piano vamp
    s.hit("rim", 2.0, pan=-0.4)                  # frame-locked eye cue
    s.hit("ping", 4.5, pan=0.3, freq="A5")       # bright confirmation
    s.mux("reel-raw.mp4", "reel.mp4")            # mux AAC 192k + delete temp wav
"""

import math
import os
import re
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path
import numpy as np

SR = 44100
TWO_PI = 2.0 * math.pi
FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"

_SEMITONES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
_NOTE_RE = re.compile(r"^([A-Ga-g])([#b]?)(-?\d)$")

F_LYDIAN = ["F4", "G4", "A4", "B4", "C5", "D5", "E5", "F5", "G5", "A5"]
F_LYDIAN_LOW = ["F2", "G2", "A2", "B2", "C3", "D3", "E3", "F3"]

# Default 4-bar lower-register progression: | F6 | G7/F | F6 | Gm7 -> C9 |
_PEANUTS_LH = [
    [(0.00, ["F3", "A3", "C4", "D4"], 0.36),
     (0.83, ["F3", "A3", "C4", "D4"], 0.28),
     (1.33, ["F3", "A3", "C4", "D4"], 0.42)],
    [(0.00, ["F3", "G3", "B3", "D4"], 0.36),
     (0.83, ["F3", "G3", "B3", "D4"], 0.28),
     (1.33, ["F3", "G3", "B3", "D4"], 0.42)],
    [(0.00, ["F3", "A3", "C4", "D4"], 0.36),
     (0.83, ["F3", "A3", "C4", "D4"], 0.28),
     (1.33, ["F3", "A3", "C4", "D4"], 0.42)],
    [(0.00, ["G3", "Bb3", "D4", "F4"], 0.40),
     (1.00, ["G3", "Bb3", "C4", "E4"], 0.44),
     (1.83, ["G3", "Bb3", "C4", "E4"], 0.24)],
]

_PEANUTS_BASS = [
    [(0.00, "F2"), (0.50, "A2"), (1.00, "C3"), (1.50, "D3")],
    [(0.00, "F2"), (0.50, "G2"), (1.00, "B2"), (1.50, "D3")],
    [(0.00, "F2"), (0.50, "C3"), (1.00, "A2"), (1.50, "G2")],
    [(0.00, "G2"), (0.50, "Bb2"), (1.00, "C3"), (1.50, "E2")],
]


def hz(note_or_freq):
    """Accept Hz float/int or note string like 'F3', 'Bb2', 'C#5'."""
    if isinstance(note_or_freq, (int, float)):
        return float(note_or_freq)
    m = _NOTE_RE.match(str(note_or_freq).strip())
    if not m:
        raise ValueError(f"Invalid note: {note_or_freq!r}")
    semi = _SEMITONES[m.group(1).upper()]
    if m.group(2) == "#":
        semi += 1
    elif m.group(2) == "b":
        semi -= 1
    octave = int(m.group(3))
    midi = (octave + 1) * 12 + semi
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


def _pan_pair(sig, pan):
    a = (max(-1.0, min(1.0, float(pan))) + 1.0) * 0.25 * math.pi
    return sig * math.cos(a), sig * math.sin(a)


class Score:
    def __init__(self, duration, bpm=120.0, loop=True, seed=1965):
        self.duration = float(duration)
        self.bpm = float(bpm)
        self.beat = 60.0 / self.bpm
        self.loop = bool(loop)
        self.n = int(round(self.duration * SR))
        self.L = np.zeros(self.n, dtype=np.float64)
        self.R = np.zeros(self.n, dtype=np.float64)
        self.rng = np.random.default_rng(seed)

    def _add(self, start_s, sl, sr=None):
        if sr is None:
            sr = sl
        m = len(sl)
        i0 = int(round(start_s * SR))
        if self.loop:
            idx = (np.arange(m) + (i0 % self.n)) % self.n
            self.L[idx] += sl
            self.R[idx] += sr
        else:
            if i0 >= self.n or i0 + m <= 0:
                return
            s0 = max(0, -i0)
            d0 = max(0, i0)
            cnt = min(m - s0, self.n - d0)
            self.L[d0:d0 + cnt] += sl[s0:s0 + cnt]
            self.R[d0:d0 + cnt] += sr[s0:s0 + cnt]

    # ---- Voices ----

    def piano(self, start_s, note, dur=0.52, amp=0.11, pan=0.05):
        """Warm acoustic upright piano (crisp felt hammer, woody harmonics)."""
        f = hz(note)
        n = max(1, int(round(dur * SR)))
        t = np.arange(n, dtype=np.float64) / SR
        sig = (
            1.00 * np.sin(TWO_PI * f * t) * np.exp(-t / max(0.18, dur * 0.65))
            + 0.46 * np.sin(TWO_PI * f * 2.001 * t) * np.exp(-t / max(0.12, dur * 0.42))
            + 0.22 * np.sin(TWO_PI * f * 3.004 * t) * np.exp(-t / max(0.08, dur * 0.28))
            + 0.10 * np.sin(TWO_PI * f * 4.010 * t) * np.exp(-t / 0.055)
        )
        knock = np.sin(TWO_PI * (f * 1.5 + 320.0) * t) * np.exp(-t / 0.005) * 0.22
        env = (1.0 - np.exp(-t / 0.0022)) * np.clip((dur - t) / 0.035, 0.0, 1.0)
        self._add(start_s, *_pan_pair((sig + knock) * env * amp, pan))
        return self

    def bass(self, start_s, note, dur=0.46, amp=0.20, pan=-0.08):
        """Plucky walking acoustic upright double bass."""
        f = hz(note)
        n = max(1, int(round(dur * SR)))
        t = np.arange(n, dtype=np.float64) / SR
        sig = (
            1.00 * np.sin(TWO_PI * f * t) * np.exp(-t / 0.23)
            + 0.44 * np.sin(TWO_PI * f * 2.0 * t) * np.exp(-t / 0.085)
            + 0.14 * np.sin(TWO_PI * f * 3.0 * t) * np.exp(-t / 0.035)
        ) * (1.0 - np.exp(-t / 0.003)) * np.clip((dur - t) / 0.03, 0.0, 1.0) * amp
        self._add(start_s, *_pan_pair(sig, pan))
        return self

    def marimba(self, start_s, note, dur=0.34, amp=0.18, pan=0.0):
        """Felt-mallet wooden marimba bar."""
        f = hz(note)
        n = max(1, int(round(dur * SR)))
        t = np.arange(n, dtype=np.float64) / SR
        sig = (
            1.00 * np.sin(TWO_PI * f * t) * np.exp(-t / max(0.08, dur * 0.42))
            + 0.26 * np.sin(TWO_PI * f * 3.93 * t) * np.exp(-t / 0.028)
            + 0.12 * np.sin(TWO_PI * (f * 2.0) * t) * np.exp(-t / 0.014)
        ) * (1.0 - np.exp(-t / 0.002)) * np.clip((dur - t) / 0.02, 0.0, 1.0) * amp
        self._add(start_s, *_pan_pair(sig, pan))
        return self

    def bell(self, start_s, note, dur=0.75, amp=0.14, pan=0.0):
        """Light celesta / glockenspiel sparkle for arrival beats."""
        f = hz(note)
        n = max(1, int(round(dur * SR)))
        t = np.arange(n, dtype=np.float64) / SR
        sig = (
            1.00 * np.sin(TWO_PI * f * t) * np.exp(-t / (dur * 0.45))
            + 0.35 * np.sin(TWO_PI * f * 2.0 * t) * np.exp(-t / (dur * 0.22))
            + 0.12 * np.sin(TWO_PI * f * 3.0 * t) * np.exp(-t / 0.06)
        ) * (1.0 - np.exp(-t / 0.0018)) * np.clip((dur - t) / 0.04, 0.0, 1.0) * amp
        self._add(start_s, *_pan_pair(sig, pan))
        return self

    def chord(self, start_s, notes, voice="piano", dur=0.55, amp=0.10, pan=0.0, strum=0.0):
        fn = getattr(self, voice)
        per = amp / max(1.0, math.sqrt(len(notes)))
        for idx, n in enumerate(notes):
            fn(start_s + idx * strum, n, dur=dur, amp=per, pan=pan)
        return self

    # ---- Lower-register upright bass + piano vamp bed ----

    def peanuts_bed(self, start_s=0.0, end_s=None, piano=True, bass=True, amp=1.0):
        """Walks upright bass + syncopated LH piano vamp cleanly across duration."""
        end_s = self.duration if end_s is None else float(end_s)
        scale = self.beat / 0.50
        bar_len = 2.0 * scale
        bar_idx = 0
        t_bar = float(start_s)
        while t_bar < end_s - 1e-4:
            p_bar = bar_idx % 4
            if piano:
                for off, notes, d in _PEANUTS_LH[p_bar]:
                    t0 = t_bar + off * scale
                    if t0 < end_s:
                        self.chord(t0, notes, voice="piano", dur=d * scale, amp=0.14 * amp, pan=0.12)
            if bass:
                for off, note in _PEANUTS_BASS[p_bar]:
                    t0 = t_bar + off * scale
                    if t0 < end_s:
                        self.bass(t0, note, dur=0.45 * scale, amp=0.21 * amp, pan=-0.10)
            t_bar += bar_len
            bar_idx += 1
        return self

    # ---- Frame-locked percussive eye-cue hits ----

    def hit(self, kind, start_s, pan=0.0, amp=1.0, freq=None):
        """Crisp frame-locked cues: rim, tick, wood, clunk, ping, thump, brush, chirp, swoosh, pop."""
        if kind == "rim":
            f = hz(freq) if freq is not None else 1240.0
            n = int(0.055 * SR); t = np.arange(n) / SR
            sig = (np.sin(TWO_PI * f * t) * np.exp(-t / 0.009)
                   + 0.45 * np.sin(TWO_PI * f * 2.35 * t) * np.exp(-t / 0.004))
            sig *= (1.0 - np.exp(-t / 0.001)) * 0.16 * amp
            self._add(start_s, *_pan_pair(sig, pan))
        elif kind == "tick":
            f = hz(freq) if freq is not None else 1850.0
            n = int(0.032 * SR); t = np.arange(n) / SR
            sig = np.sin(TWO_PI * f * t) * np.exp(-t / 0.0045) * (1.0 - np.exp(-t / 0.0006)) * 0.14 * amp
            self._add(start_s, *_pan_pair(sig, pan))
        elif kind == "wood":
            f = hz(freq) if freq is not None else 620.0
            self.marimba(start_s, f, dur=0.14, amp=0.20 * amp, pan=pan)
        elif kind == "clunk":
            n = int(0.14 * SR); t = np.arange(n) / SR
            sig = (0.75 * np.sin(TWO_PI * 185.0 * t) * np.exp(-t / 0.026)
                   + 0.45 * np.sin(TWO_PI * 262.0 * t) * np.exp(-t / 0.018)
                   + 0.35 * np.sin(TWO_PI * 960.0 * t) * np.exp(-t / 0.006))
            sig *= (1.0 - np.exp(-t / 0.0012)) * 0.22 * amp
            self._add(start_s, *_pan_pair(sig, pan))
        elif kind == "ping":
            f = hz(freq) if freq is not None else hz("A5")
            self.piano(start_s, f, dur=0.45, amp=0.16 * amp, pan=pan)
            self.bell(start_s, f * 2.0, dur=0.35, amp=0.09 * amp, pan=pan)
        elif kind == "thump":
            f0 = hz(freq) if freq is not None else 78.0
            n = int(0.20 * SR); t = np.arange(n) / SR
            f = f0 + f0 * 1.1 * np.exp(-t * 42.0)
            sig = np.sin(np.cumsum(TWO_PI * f / SR)) * np.exp(-t / 0.065) * (1.0 - np.exp(-t / 0.002)) * 0.28 * amp
            self._add(start_s, *_pan_pair(sig, pan))
        elif kind == "brush":
            n = int(0.10 * SR); t = np.arange(n) / SR
            noise = self.rng.standard_normal(n)
            hp = np.diff(noise, prepend=noise[0])
            body = np.sin(TWO_PI * 220.0 * t) * np.exp(-t / 0.016) * 0.22
            sig = (hp * np.exp(-t / 0.03) * 0.22 + body) * (1.0 - np.exp(-t / 0.002)) * 0.14 * amp
            self._add(start_s, *_pan_pair(sig, pan))
        elif kind == "chirp":
            f0 = hz(freq) if freq is not None else 1180.0
            n = int(0.085 * SR); t = np.arange(n) / SR
            f = f0 * (1.0 + 0.38 * np.sin(math.pi * t / 0.085))
            env = np.sin(math.pi * t / 0.085) ** 1.4
            sig = np.sin(np.cumsum(TWO_PI * f / SR)) * env * 0.12 * amp
            self._add(start_s, *_pan_pair(sig, pan))
        elif kind == "swoosh":
            n = int(0.18 * SR); t = np.arange(n) / SR
            noise = self.rng.standard_normal(n)
            bp = np.diff(noise, prepend=noise[0])
            bp = np.convolve(bp, np.ones(11) / 11.0, mode="same")
            env = (np.sin(math.pi * t / 0.18) ** 1.8)
            self._add(start_s, *_pan_pair(bp * env * 0.16 * amp, pan))
        elif kind == "pop":
            f0 = hz(freq) if freq is not None else 520.0
            n = int(0.06 * SR); t = np.arange(n) / SR
            f = f0 * (1.0 + 0.9 * np.exp(-t / 0.012))
            sig = np.sin(np.cumsum(TWO_PI * f / SR)) * np.exp(-t / 0.018) * (1.0 - np.exp(-t / 0.001)) * 0.20 * amp
            self._add(start_s, *_pan_pair(sig, pan))
        else:
            raise ValueError(f"Unknown hit kind: {kind!r}")
        return self

    # ---- Mix & Export ----

    def render_stereo(self, room=True, peak=0.88):
        L = self.L.copy()
        R = self.R.copy()
        if room:
            for delay_s, gL, gR in ((0.037, 0.10, 0.06), (0.079, 0.05, 0.09)):
                shift = int(round(delay_s * SR))
                if self.loop:
                    L += np.roll(self.R, shift) * gL
                    R += np.roll(self.L, shift) * gR
                elif shift < self.n:
                    L[shift:] += self.R[:-shift] * gL
                    R[shift:] += self.L[:-shift] * gR
        L = np.tanh(L * 1.15)
        R = np.tanh(R * 1.15)
        mx = max(float(np.max(np.abs(L))), float(np.max(np.abs(R))), 1e-9)
        if mx > peak:
            scale = peak / mx
            L *= scale
            R *= scale
        return L, R

    def save(self, wav_path, room=True, peak=0.88):
        wav_path = Path(wav_path)
        L, R = self.render_stereo(room=room, peak=peak)
        inter = np.empty(self.n * 2, dtype=np.int16)
        inter[0::2] = np.clip(L * 32767.0, -32768, 32767).astype(np.int16)
        inter[1::2] = np.clip(R * 32767.0, -32768, 32767).astype(np.int16)
        with wave.open(str(wav_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(inter.tobytes())
        return wav_path

    def mux(self, video_mp4, out_mp4=None, bitrate="192k", room=True):
        """Muxes this score onto video_mp4 as AAC stereo (+faststart) and deletes temp WAV."""
        video_mp4 = Path(video_mp4)
        in_place = out_mp4 is None or Path(out_mp4).resolve() == video_mp4.resolve()
        target = video_mp4.with_suffix(".muxtmp.mp4") if in_place else Path(out_mp4)
        fd, tmp_wav = tempfile.mkstemp(suffix=".wav", prefix="retro_score_")
        os.close(fd)
        try:
            self.save(tmp_wav, room=room)
            subprocess.check_call([
                FFMPEG, "-y", "-loglevel", "error",
                "-i", str(video_mp4), "-i", tmp_wav,
                "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", bitrate,
                "-movflags", "+faststart", "-shortest",
                str(target),
            ])
            if in_place:
                os.replace(target, video_mp4)
                return video_mp4
            return target
        finally:
            if os.path.exists(tmp_wav):
                os.unlink(tmp_wav)
            if in_place and target.exists():
                target.unlink()
