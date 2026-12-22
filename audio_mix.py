from __future__ import annotations

import math
import random
import struct
import subprocess
import wave
from pathlib import Path
from typing import List, Optional, Tuple


SAMPLE_RATE = 44100
SFX_DIR = Path(__file__).resolve().parent / "sfx"


def _find_custom_sfx(kind: str) -> Optional[Path]:
    """Use a real CC0 foley audio file from ./sfx/<kind>.(wav|mp3|ogg) when present."""
    if not SFX_DIR.exists():
        return None
    k = kind.lower().strip()
    for ext in (".wav", ".mp3", ".ogg", ".m4a"):
        cand = SFX_DIR / f"{k}{ext}"
        if cand.exists():
            return cand
    return None


def _clamp16(val: float) -> int:
    return int(max(-32767.0, min(32767.0, val * 32767.0)))


def _write_stereo_wav(path: Path, left: List[float], right: Optional[List[float]] = None) -> Path:
    if right is None:
        right = left
    frames = bytearray()
    for l_val, r_val in zip(left, right):
        frames.extend(struct.pack("<hh", _clamp16(l_val), _clamp16(r_val)))
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(bytes(frames))
    return path


def generate_music_bed(
    out_wav: Path,
    duration: float,
    mood: str = "tension_arc",
    silence_windows: Optional[List[Tuple[float, float, float]]] = None,
    drop_at: Optional[float] = None,
    pull_windows: Optional[List[Tuple[float, float, float]]] = None,
) -> Path:
    """Synthesize a royalty-free procedural music bed (0 credits, 0 copyright).

    Moods:
      - phonk_drop: light sparse pulse before drop_at -> explosive distorted 808 + cowbell Phonk groove after drop_at!
      - epic_battle: 3-act swelling minor chord strings + deep taiko war drums + rising climax energy
      - twist_tension: driving dark-pop / piano-string arpeggio pulse (pulls low cleanly on whisper twists)
      - tension_arc: starts eerie/minimal, builds suspense + pulse toward climax
      - scary / eerie / horror: dark drone + heartbeat pulse + creepy bell notes
      - upbeat / funny / obby: bouncy pentatonic synth plucks
      - drama: atmospheric minor synth pad
    """
    n_samples = max(1, int(SAMPLE_RATE * (duration + 0.5)))
    left = [0.0] * n_samples
    right = [0.0] * n_samples
    rng = random.Random(42)

    mood_key = mood.lower().strip()
    if mood_key == "phonk_drop":
        # Authentic drift-phonk style: cowbell melody + punchy kick + distorted 808 + tight hats after drop_at!
        drop_t = float(drop_at) if drop_at is not None else duration * 0.42
        bpm = 132.0
        beat_s = 60.0 / bpm
        sub_s = beat_s / 2.0
        # Classic dark Phonk cowbell riff (E minor pentatonic / phrygian feel)
        riff = [659.25, 659.25, 783.99, 659.25, 587.33, 659.25, 493.88, 0.0,
                659.25, 659.25, 783.99, 987.77, 880.00, 783.99, 659.25, 587.33]
        bass_notes = [82.41, 82.41, 65.41, 73.42]  # E2, E2, C2, D2
        for i in range(n_samples):
            t = i / SAMPLE_RATE
            if t < drop_t:
                # Sparse bouncy pre-drop pulse so the drop HITS hard
                bt = t % beat_s
                tick = 0.08 * math.exp(-bt * 26.0) * rng.uniform(-1.0, 1.0)
                low_pulse = 0.14 * math.exp(-bt * 12.0) * math.sin(2.0 * math.pi * 68.0 * bt)
                # Subtle buildup riser in last 1.6s before drop
                rise = 0.0
                if drop_t - 1.6 <= t < drop_t:
                    rp = (t - (drop_t - 1.6)) / 1.6
                    rise = (rp ** 2.1) * 0.24 * math.sin(2.0 * math.pi * (90.0 + 420.0 * rp * rp) * t)
                val = tick + low_pulse + rise
                left[i] = val
                right[i] = val
            else:
                dt = t - drop_t
                step = int(dt / sub_s)
                lt = dt - step * sub_s
                bt = dt % beat_s
                bar = (step // 8) % len(bass_notes)
                bf = bass_notes[bar]

                # Heavy punch kick + distorted 808 sub
                kick = 0.42 * math.exp(-bt * 15.0) * math.sin(2.0 * math.pi * (125.0 * math.exp(-bt * 18.0) + 42.0) * bt)
                sub808 = 0.34 * math.tanh(2.6 * math.sin(2.0 * math.pi * bf * dt) * math.exp(-(dt % (beat_s * 2.0)) * 2.2))

                # Sharp snappy clap/snare on beats 2 & 4
                snare = 0.0
                beat_idx = int(dt / beat_s) % 4
                if beat_idx in (1, 3) and bt < 0.16:
                    snare = 0.28 * math.exp(-bt * 24.0) * (rng.uniform(-1.0, 1.0) + 0.35 * math.sin(2.0 * math.pi * 195.0 * bt))

                # Crisp 808 cowbell riff (dual detuned square-ish oscillators)
                cf = riff[step % len(riff)]
                cow = 0.0
                if cf > 0:
                    c_env = math.exp(-lt * 13.5)
                    sq1 = 1.0 if math.sin(2.0 * math.pi * cf * lt) > 0 else -1.0
                    sq2 = 1.0 if math.sin(2.0 * math.pi * (cf * 1.48) * lt) > 0 else -1.0
                    cow = 0.145 * c_env * (0.58 * sq1 + 0.42 * sq2)

                # Rolling hi-hats
                ht = dt % (sub_s * 0.5)
                hat = 0.065 * math.exp(-ht * 55.0) * rng.uniform(-1.0, 1.0)

                val = math.tanh(1.15 * (kick + sub808 + snare + cow + hat))
                left[i] = val + cow * 0.12
                right[i] = val - cow * 0.12 + hat * 0.25
    elif mood_key == "epic_battle":
        # 3-act swelling orchestral-electronic battle score
        chords = [
            [110.0, 130.81, 164.81],  # Am
            [87.31, 110.0, 130.81],   # F
            [98.0, 123.47, 146.83],   # G
            [82.41, 103.83, 123.47],  # E
        ]
        bar_s = 3.2
        beat_s = 0.55
        for i in range(n_samples):
            t = i / SAMPLE_RATE
            prog = min(1.0, t / max(1.0, duration))
            act_gain = 0.55 + 0.65 * (prog ** 1.25)
            ch = chords[int(t / bar_s) % len(chords)]
            # Rich warm string pad
            pad = sum(
                math.sin(2.0 * math.pi * f * t) + 0.45 * math.sin(2.0 * math.pi * (f * 2.003) * t)
                for f in ch
            ) / 4.2
            # Pulsing ostinato strings ramp up in Act 2+
            ost_t = t % 0.275
            ost = 0.0
            if prog > 0.22:
                ost_f = ch[int(t / 0.275) % 3] * 2.0
                ost = min(1.0, (prog - 0.22) * 2.0) * 0.14 * math.exp(-ost_t * 10.5) * math.tanh(1.8 * math.sin(2.0 * math.pi * ost_f * ost_t))
            # Taiko war drums intensify in Act 3
            drum = 0.0
            if prog > 0.35:
                dt = t % beat_s
                if dt < 0.28:
                    drum = min(1.0, (prog - 0.35) * 2.2) * 0.34 * math.exp(-dt * 11.0) * math.sin(2.0 * math.pi * (95.0 * math.exp(-dt * 10.0) + 40.0) * dt)
            val = (pad * 0.42 + ost + drum) * act_gain
            left[i] = val * 0.96
            right[i] = val * 0.92 + ost * 0.22
    elif mood_key == "mystery_epic":
        # Cinematic mystery-adventure score: haunting music-box/piano pulse -> climbing tension -> huge sunset twist swell!
        chords = [
            [146.83, 174.61, 220.00],  # Dm
            [116.54, 146.83, 174.61],  # Bb
            [130.81, 164.81, 196.00],  # C
            [110.00, 130.81, 164.81],  # Am
        ]
        bar_s = 3.2
        for i in range(n_samples):
            t = i / SAMPLE_RATE
            prog = min(1.0, t / max(1.0, duration))
            ch = chords[int(t / bar_s) % len(chords)]
            # Lush warm cinematic pad
            pad = sum(
                math.sin(2.0 * math.pi * f * t) + 0.42 * math.sin(2.0 * math.pi * (f * 2.004) * t)
                for f in ch
            ) / 4.4
            # Delicate twinkling mystery arpeggio
            step_s = 0.40 if prog < 0.6 else 0.26
            st = t % step_s
            af = ch[int(t / step_s) % 3] * (2.0 if prog < 0.7 else 4.0)
            arp = 0.14 * math.exp(-st * 6.2) * (math.sin(2.0 * math.pi * af * st) + 0.3 * math.sin(2.0 * math.pi * af * 2.0 * st))
            # Deep dramatic sub pulse enters during climb/reveal
            sub = 0.0
            if prog > 0.25:
                sub = min(1.0, (prog - 0.25) * 1.8) * 0.24 * math.sin(2.0 * math.pi * (ch[0] * 0.5) * t)
            # Heavy cinematic war-drum heartbeat on final act
            boom = 0.0
            if prog > 0.62:
                bt = t % 0.80
                if bt < 0.32:
                    boom = min(1.0, (prog - 0.62) * 2.8) * 0.36 * math.exp(-bt * 9.5) * math.sin(2.0 * math.pi * (92.0 * math.exp(-bt * 8.0) + 34.0) * bt)
            gain = 0.58 + 0.62 * (prog ** 1.15)
            val = (pad * 0.45 + arp + sub + boom) * gain
            left[i] = val + arp * 0.15
            right[i] = val - arp * 0.12
    elif mood_key == "twist_tension":
        # Clean driving dark-pop / piano-string arpeggio build (suspenseful, not screechy)
        chords = [
            [146.83, 174.61, 220.00, 293.66],  # Dm
            [116.54, 146.83, 174.61, 233.08],  # Bb
            [130.81, 164.81, 196.00, 261.63],  # C
            [110.00, 130.81, 164.81, 220.00],  # Am
        ]
        bar_s = 2.4
        step_s = 0.30
        for i in range(n_samples):
            t = i / SAMPLE_RATE
            prog = min(1.0, t / max(1.0, duration))
            ch = chords[int(t / bar_s) % len(chords)]
            step = int(t / step_s)
            lt = t - step * step_s
            pf = ch[step % len(ch)] * 2.0
            piano = math.exp(-lt * 6.5) * (0.20 * math.sin(2.0 * math.pi * pf * lt) + 0.08 * math.sin(2.0 * math.pi * pf * 2.0 * lt))
            sub = 0.16 * (0.55 + 0.65 * prog) * math.sin(2.0 * math.pi * (ch[0] * 0.5) * t)
            kt = t % 0.60
            kick = 0.14 * prog * math.exp(-kt * 16.0) * math.sin(2.0 * math.pi * (88.0 - 45.0 * min(1.0, kt * 10.0)) * kt)
            val = piano + sub + kick
            left[i] = val + piano * 0.14
            right[i] = val - piano * 0.10
    elif mood_key in ("tension_arc", "scary", "eerie", "horror", "spooky"):
        notes = [55.0, 58.27, 51.91, 49.0]  # A1, Bb1, Ab1, G1
        bell_freqs = [440.0, 466.16, 415.30, 311.13]
        beat_len = 2.6
        is_arc = mood_key == "tension_arc"
        for i in range(n_samples):
            t = i / SAMPLE_RATE
            prog = min(1.0, t / max(1.0, duration))
            intensity = (0.48 + 0.65 * prog) if is_arc else 0.85
            bar = int(t / beat_len) % len(notes)
            base = notes[bar]

            drone = (
                0.28 * math.sin(2.0 * math.pi * base * t)
                + 0.18 * math.sin(2.0 * math.pi * (base * 1.008) * t)
                + 0.11 * math.sin(2.0 * math.pi * (base * 2.0) * t)
            )
            # Subtle sub-harmonic rumble ramps up late in tension_arc
            sub = 0.0
            if is_arc and prog > 0.35:
                sub = 0.16 * (prog - 0.35) * math.sin(2.0 * math.pi * (base * 0.5) * t)

            # Heartbeat pulse accelerates subtly toward climax
            pulse_period = (1.35 - 0.55 * prog) if is_arc else 1.25
            pulse_t = t % max(0.55, pulse_period)
            thump = 0.0
            if pulse_t < 0.24:
                thump = 0.22 * math.exp(-pulse_t * 15.0) * math.sin(2.0 * math.pi * 52.0 * pulse_t)
            if 0.16 < pulse_t < 0.36:
                dt = pulse_t - 0.16
                thump += 0.14 * math.exp(-dt * 18.0) * math.sin(2.0 * math.pi * 48.0 * dt)

            # Sparse creepy music-box chime
            chime_t = t % beat_len
            chime_f = bell_freqs[bar]
            chime = 0.0
            if chime_t < 1.25:
                chime = 0.095 * math.exp(-chime_t * 3.8) * math.sin(2.0 * math.pi * chime_f * chime_t)

            lfo = 0.58 + 0.42 * math.sin(2.0 * math.pi * 0.25 * t)
            hiss = rng.uniform(-0.008, 0.008) * intensity
            val = ((drone * lfo * 0.52) + sub + thump * intensity + chime) * (0.72 + 0.32 * intensity)
            left[i] = val * 0.94 + hiss
            right[i] = val * 0.90 + chime * 0.25 + hiss * 0.7
    elif mood_key in ("upbeat", "funny", "obby", "happy"):
        chord_roots = [261.63, 329.63, 392.00, 349.23]
        bpm = 128.0
        step_s = 60.0 / bpm / 2.0
        for i in range(n_samples):
            t = i / SAMPLE_RATE
            step = int(t / step_s)
            local_t = t - step * step_s
            root = chord_roots[(step // 8) % len(chord_roots)]
            mults = [1.0, 1.25, 1.5, 2.0, 1.5, 1.25, 1.0, 1.5]
            f = root * mults[step % len(mults)]
            env = math.exp(-local_t * 11.0)
            pluck = env * (0.18 * math.sin(2.0 * math.pi * f * local_t) + 0.08 * math.sin(2.0 * math.pi * f * 2.0 * local_t))
            kick_t = t % (step_s * 2.0)
            kick = 0.16 * math.exp(-kick_t * 18.0) * math.sin(2.0 * math.pi * (95.0 - 55.0 * min(1.0, kick_t * 8.0)) * kick_t)
            bass = 0.12 * math.sin(2.0 * math.pi * (root * 0.5) * t)
            left[i] = pluck + kick + bass
            right[i] = pluck * 0.9 + kick + bass * 0.95
    else:
        notes = [220.0, 196.0, 174.61, 164.81]
        bar_s = 2.4
        for i in range(n_samples):
            t = i / SAMPLE_RATE
            bar = int(t / bar_s) % len(notes)
            f = notes[bar]
            pad = (
                0.18 * math.sin(2.0 * math.pi * f * t)
                + 0.12 * math.sin(2.0 * math.pi * (f * 1.5) * t)
                + 0.08 * math.sin(2.0 * math.pi * (f * 1.004) * t)
            )
            mod = 0.7 + 0.3 * math.sin(2.0 * math.pi * 0.4 * t)
            left[i] = pad * mod
            right[i] = pad * (0.7 + 0.3 * math.cos(2.0 * math.pi * 0.4 * t))

    # Dramatic dead-silence drops (floor=0.0 for comedy/record stops, subtle floor for tension)
    if silence_windows:
        ramp = int(SAMPLE_RATE * 0.045)
        for win in silence_windows:
            if len(win) == 3:
                ws, we, floor = win
            else:
                ws, we = win
                floor = 0.0
            s0 = max(0, int(ws * SAMPLE_RATE))
            s1 = min(n_samples, int(we * SAMPLE_RATE))
            for i in range(s0, s1):
                if i - s0 < ramp:
                    g = 1.0 - (1.0 - floor) * ((i - s0) / max(1, ramp))
                elif s1 - i < ramp:
                    g = floor + (1.0 - floor) * (1.0 - (s1 - i) / max(1, ramp))
                else:
                    g = floor
                left[i] *= g
                right[i] *= g

    # Tension pull windows (drops music smoothly to ~10% for whispered twists!)
    if pull_windows:
        ramp = int(SAMPLE_RATE * 0.18)
        for ws, we, floor in pull_windows:
            s0 = max(0, int(ws * SAMPLE_RATE))
            s1 = min(n_samples, int(we * SAMPLE_RATE))
            for i in range(s0, s1):
                if i - s0 < ramp:
                    g = 1.0 - (1.0 - floor) * ((i - s0) / max(1, ramp))
                elif s1 - i < ramp:
                    g = floor + (1.0 - floor) * (1.0 - (s1 - i) / max(1, ramp))
                else:
                    g = floor
                left[i] *= g
                right[i] *= g

    # Gentle fade-in / fade-out
    fade_n = min(n_samples // 4, int(SAMPLE_RATE * 0.7))
    for i in range(fade_n):
        g = i / max(1, fade_n)
        left[i] *= g
        right[i] *= g
        left[-1 - i] *= g
        right[-1 - i] *= g

    return _write_stereo_wav(out_wav, left, right)


def generate_sfx_wav(out_wav: Path, kind: str = "boom") -> Path:
    """Synthesize punchy royalty-free procedural SFX (14+ distinct sounds)."""
    k = kind.lower().strip()

    if k == "whoosh":
        dur = 0.36
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(7)
        samples, lp = [], 0.0
        for i in range(n):
            p = i / n
            env = math.sin(math.pi * p) ** 1.4
            alpha = 0.06 + 0.46 * math.sin(math.pi * p)
            lp = lp + alpha * (rng.uniform(-1.0, 1.0) - lp)
            samples.append(lp * env * 0.58)
        return _write_stereo_wav(out_wav, samples)

    if k in ("ding", "notification"):
        dur = 0.48
        n = int(SAMPLE_RATE * dur)
        samples = [
            0.30 * math.exp(-(i / SAMPLE_RATE) * 7.2)
            * (
                math.sin(2.0 * math.pi * 880.0 * (i / SAMPLE_RATE))
                + 0.48 * math.sin(2.0 * math.pi * 1760.0 * (i / SAMPLE_RATE))
            )
            for i in range(n)
        ]
        return _write_stereo_wav(out_wav, samples)

    if k == "chat_pop":
        # Crisp upward Roblox-style chat notification pop
        dur = 0.14
        n = int(SAMPLE_RATE * dur)
        samples, phase = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            freq = 560.0 + 780.0 * (t / dur)
            phase += 2.0 * math.pi * freq / SAMPLE_RATE
            env = math.sin(math.pi * min(1.0, t / dur)) ** 0.85 * math.exp(-t * 9.0)
            samples.append(0.42 * env * math.sin(phase))
        return _write_stereo_wav(out_wav, samples)

    if k == "error_beep":
        # Harsh iconic system disconnect/error double beep
        dur = 0.42
        n = int(SAMPLE_RATE * dur)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            if t < 0.14:
                f, env = 390.0, 0.36
            elif 0.18 <= t < 0.36:
                f, env = 270.0, 0.40 * math.exp(-(t - 0.18) * 6.0)
            else:
                f, env = 0.0, 0.0
            sq = 1.0 if math.sin(2.0 * math.pi * f * t) > 0 else -1.0
            samples.append((0.65 * sq + 0.35 * math.sin(2.0 * math.pi * f * t)) * env)
        return _write_stereo_wav(out_wav, samples)

    if k == "glitch":
        dur = 0.26
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(99)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = 1.0 - (i / n)
            f = [280.0, 620.0, 190.0, 910.0][(i // 650) % 4]
            sq = 1.0 if math.sin(2.0 * math.pi * f * t) > 0 else -1.0
            samples.append((0.30 * sq + 0.16 * rng.uniform(-1.0, 1.0)) * env)
        return _write_stereo_wav(out_wav, samples)

    if k == "riser":
        # Tense horror riser swell leading into a reveal
        dur = 2.4
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(17)
        samples, phase, lp = [], 0.0, 0.0
        for i in range(n):
            p = i / n
            env = (p ** 2.2) * (1.0 - max(0.0, (p - 0.96) / 0.04))
            freq = 65.0 + 480.0 * (p ** 2.1)
            phase += 2.0 * math.pi * freq / SAMPLE_RATE
            lp = lp + (0.04 + 0.36 * p) * (rng.uniform(-1.0, 1.0) - lp)
            tone = 0.38 * math.sin(phase) + 0.22 * math.sin(phase * 1.06) + 0.34 * lp
            samples.append(tone * env * 0.85)
        return _write_stereo_wav(out_wav, samples)

    if k == "scare_hit":
        # Dissonant horror brass/string stinger chord
        dur = 1.35
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(31)
        freqs = [110.0, 116.54, 155.56, 311.13, 659.25]
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = math.exp(-t * 2.7) * min(1.0, t / 0.015)
            chord = sum(math.tanh(1.8 * math.sin(2.0 * math.pi * f * t)) for f in freqs) / len(freqs)
            burst = rng.uniform(-0.22, 0.22) * math.exp(-t * 14.0)
            samples.append((chord * 0.72 + burst) * env)
        return _write_stereo_wav(out_wav, samples)

    if k == "heartbeat":
        # Double thump suspense heartbeat
        dur = 1.1
        n = int(SAMPLE_RATE * dur)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            val = 0.0
            if t < 0.25:
                val += 0.65 * math.exp(-t * 16.0) * math.sin(2.0 * math.pi * (58.0 - 18.0 * t * 4.0) * t)
            if 0.26 <= t < 0.56:
                dt = t - 0.26
                val += 0.50 * math.exp(-dt * 19.0) * math.sin(2.0 * math.pi * (52.0 - 16.0 * dt * 4.0) * dt)
            samples.append(val)
        return _write_stereo_wav(out_wav, samples)

    if k == "footsteps":
        # Rapid hallway running footsteps
        dur = 1.65
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(53)
        samples = [0.0] * n
        step_times = [0.0, 0.26, 0.50, 0.76, 1.00, 1.24, 1.46]
        for s_idx, st in enumerate(step_times):
            start_i = int(st * SAMPLE_RATE)
            step_n = int(0.11 * SAMPLE_RATE)
            pitch = 105.0 if s_idx % 2 == 0 else 92.0
            for j in range(step_n):
                if start_i + j >= n:
                    break
                lt = j / SAMPLE_RATE
                env = math.exp(-lt * 34.0)
                thud = 0.42 * math.sin(2.0 * math.pi * pitch * lt) + 0.24 * rng.uniform(-1.0, 1.0)
                samples[start_i + j] += thud * env
        return _write_stereo_wav(out_wav, samples)

    if k == "door_slam":
        dur = 0.68
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(61)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = math.exp(-t * 8.5)
            thump = 0.78 * math.sin(2.0 * math.pi * (88.0 * math.exp(-t * 9.0) + 28.0) * t)
            slap = 0.48 * rng.uniform(-1.0, 1.0) * math.exp(-t * 28.0)
            samples.append(math.tanh(1.5 * (thump + slap) * env))
        return _write_stereo_wav(out_wav, samples)

    if k == "door_creak":
        dur = 1.15
        n = int(SAMPLE_RATE * dur)
        samples, phase = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = t / dur
            env = math.sin(math.pi * p) ** 0.7
            wobble = 210.0 + 95.0 * math.sin(2.0 * math.pi * 1.4 * t) + 28.0 * math.sin(2.0 * math.pi * 24.0 * t)
            phase += 2.0 * math.pi * wobble / SAMPLE_RATE
            saw = ((phase / (2.0 * math.pi)) % 1.0) * 2.0 - 1.0
            samples.append(0.18 * saw * env)
        return _write_stereo_wav(out_wav, samples)

    if k == "clock_tick":
        dur = 2.0
        n = int(SAMPLE_RATE * dur)
        samples = [0.0] * n
        for idx, st in enumerate([0.0, 0.5, 1.0, 1.5]):
            s0 = int(st * SAMPLE_RATE)
            f = 1900.0 if idx % 2 == 0 else 1450.0
            for j in range(int(0.03 * SAMPLE_RATE)):
                if s0 + j >= n:
                    break
                lt = j / SAMPLE_RATE
                samples[s0 + j] += 0.34 * math.exp(-lt * 130.0) * math.sin(2.0 * math.pi * f * lt)
        return _write_stereo_wav(out_wav, samples)

    if k == "cash_pop":
        # Crisp bright cha-ching / dollar register ding
        dur = 0.28
        n = int(SAMPLE_RATE * dur)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = math.exp(-t * 14.0)
            s = (
                0.34 * math.sin(2.0 * math.pi * 1318.5 * t)
                + 0.28 * math.sin(2.0 * math.pi * 1975.5 * t)
                + (0.26 * math.sin(2.0 * math.pi * 2637.0 * (t - 0.04)) if t > 0.04 else 0.0)
            )
            samples.append(s * env)
        return _write_stereo_wav(out_wav, samples)

    if k == "boing":
        # Playful cartoon jump pop
        dur = 0.24
        n = int(SAMPLE_RATE * dur)
        samples, phase = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = t / dur
            freq = 180.0 + 440.0 * (p ** 0.75) + 45.0 * math.sin(2.0 * math.pi * 24.0 * t)
            phase += 2.0 * math.pi * freq / SAMPLE_RATE
            env = math.sin(math.pi * p) ** 0.65 * math.exp(-t * 4.5)
            samples.append(0.45 * env * math.sin(phase))
        return _write_stereo_wav(out_wav, samples)

    if k == "cash_rain":
        # Shower of sparkling coin/bill chimes
        dur = 1.65
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(101)
        samples = [0.0] * n
        for idx in range(14):
            s0 = int((idx * 0.105 + rng.uniform(0.0, 0.03)) * SAMPLE_RATE)
            freq = rng.choice([1174.66, 1318.5, 1567.98, 1760.0, 2093.0])
            for j in range(int(0.18 * SAMPLE_RATE)):
                if s0 + j >= n:
                    break
                lt = j / SAMPLE_RATE
                samples[s0 + j] += 0.18 * math.exp(-lt * 18.0) * math.sin(2.0 * math.pi * freq * lt)
        return _write_stereo_wav(out_wav, samples)

    if k == "stair_step":
        # Punchy sneaker-on-concrete step thud (great for Floor Fifty HUSS!)
        dur = 0.16
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(112)
        samples, lp = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            thud = 0.72 * math.exp(-t * 28.0) * math.sin(2.0 * math.pi * (125.0 * math.exp(-t * 16.0) + 46.0) * t)
            lp = lp + 0.35 * (rng.uniform(-1.0, 1.0) - lp)
            scuff = 0.34 * math.exp(-t * 42.0) * lp
            samples.append(math.tanh(1.5 * (thud + scuff)))
        return _write_stereo_wav(out_wav, samples)

    if k == "elevator_ding":
        dur = 0.78
        n = int(SAMPLE_RATE * dur)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            s = 0.32 * math.exp(-t * 5.2) * (math.sin(2.0 * math.pi * 1046.5 * t) + 0.35 * math.sin(2.0 * math.pi * 2093.0 * t))
            if t >= 0.18:
                dt = t - 0.18
                s += 0.34 * math.exp(-dt * 4.5) * (math.sin(2.0 * math.pi * 1318.5 * dt) + 0.32 * math.sin(2.0 * math.pi * 2637.0 * dt))
            samples.append(s)
        return _write_stereo_wav(out_wav, samples)

    if k == "elevator_slide":
        dur = 0.55
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(121)
        samples, lp = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = t / dur
            env = math.sin(math.pi * p) ** 0.75
            lp = lp + 0.14 * (rng.uniform(-1.0, 1.0) - lp)
            hum = 0.12 * math.sin(2.0 * math.pi * (110.0 + 35.0 * p) * t)
            samples.append((lp * 0.45 + hum) * env)
        return _write_stereo_wav(out_wav, samples)

    if k == "elevator_break":
        # Heavy metal clunk + power-down groan
        dur = 1.25
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(129)
        samples, phase = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            clunk = 0.78 * math.exp(-t * 14.0) * (math.sin(2.0 * math.pi * 92.0 * t) + 0.65 * rng.uniform(-1.0, 1.0))
            gf = max(36.0, 260.0 * math.exp(-t * 2.1))
            phase += 2.0 * math.pi * gf / SAMPLE_RATE
            groan = 0.28 * math.exp(-t * 2.0) * (1.0 if math.sin(phase) > 0 else -1.0)
            samples.append(math.tanh(1.4 * (clunk + groan)))
        return _write_stereo_wav(out_wav, samples)

    if k == "record_scratch":
        dur = 0.46
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(137)
        samples, phase = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = t / dur
            freq = 640.0 * (1.0 - p) ** 1.7 + 38.0
            phase += 2.0 * math.pi * freq / SAMPLE_RATE
            env = (1.0 - p) ** 0.7 * min(1.0, p / 0.04)
            zipper = math.sin(phase) * (0.65 + 0.35 * math.sin(2.0 * math.pi * 38.0 * t))
            grit = 0.25 * rng.uniform(-1.0, 1.0)
            samples.append((zipper * 0.58 + grit) * env)
        return _write_stereo_wav(out_wav, samples)

    if k == "phone_beep":
        dur = 0.16
        n = int(SAMPLE_RATE * dur)
        samples = [
            0.34 * math.exp(-(i / SAMPLE_RATE) * 16.0) * math.sin(2.0 * math.pi * 1560.0 * (i / SAMPLE_RATE))
            for i in range(n)
        ]
        return _write_stereo_wav(out_wav, samples)

    if k == "dog_bark":
        # Playful double blocky bark burst
        dur = 0.42
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(149)
        samples, phase = [0.0] * n, 0.0
        for st in (0.0, 0.21):
            s0 = int(st * SAMPLE_RATE)
            blen = int(0.14 * SAMPLE_RATE)
            phase = 0.0
            for j in range(blen):
                if s0 + j >= n:
                    break
                lt = j / SAMPLE_RATE
                p = lt / 0.14
                f = 520.0 * (1.0 - 0.58 * p)
                phase += 2.0 * math.pi * f / SAMPLE_RATE
                env = math.sin(math.pi * p) ** 0.7
                bark = math.tanh(2.1 * (math.sin(phase) + 0.35 * rng.uniform(-1.0, 1.0)))
                samples[s0 + j] += 0.36 * bark * env
        return _write_stereo_wav(out_wav, samples)

    if k == "crowd_cheer":
        dur = 1.65
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(163)
        left, right, lp1, lp2 = [], [], 0.0, 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = t / dur
            env = min(1.0, t / 0.18) * math.exp(-max(0.0, t - 0.45) * 1.8)
            lp1 = lp1 + 0.18 * (rng.uniform(-1.0, 1.0) - lp1)
            lp2 = lp2 + 0.20 * (rng.uniform(-1.0, 1.0) - lp2)
            swell = 0.7 + 0.3 * math.sin(2.0 * math.pi * 6.0 * t)
            left.append(lp1 * env * swell * 0.55)
            right.append(lp2 * env * swell * 0.55)
        return _write_stereo_wav(out_wav, left, right)

    if k == "crowd_gasp":
        dur = 0.48
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(171)
        samples, lp = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = t / dur
            env = (math.sin(math.pi * p) ** 1.3)
            lp = lp + (0.09 + 0.28 * p) * (rng.uniform(-1.0, 1.0) - lp)
            samples.append(lp * env * 0.48)
        return _write_stereo_wav(out_wav, samples)

    if k == "espresso_hiss":
        dur = 0.45
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(181)
        samples = [rng.uniform(-0.38, 0.38) * math.sin(math.pi * (i / n)) ** 0.9 for i in range(n)]
        return _write_stereo_wav(out_wav, samples)

    if k == "mic_tap":
        dur = 0.16
        n = int(SAMPLE_RATE * dur)
        samples = [
            0.52 * math.exp(-(i / SAMPLE_RATE) * 28.0) * math.sin(2.0 * math.pi * 165.0 * (i / SAMPLE_RATE))
            for i in range(n)
        ]
        return _write_stereo_wav(out_wav, samples)

    if k == "chop":
        # Crisp knife-on-woodboard tak!
        dur = 0.11
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(191)
        samples = [
            math.tanh(1.8 * (0.55 * math.sin(2.0 * math.pi * 420.0 * (i / SAMPLE_RATE)) + 0.45 * rng.uniform(-1.0, 1.0)) * math.exp(-(i / SAMPLE_RATE) * 48.0))
            for i in range(n)
        ]
        return _write_stereo_wav(out_wav, samples)

    if k in ("window_slam", "door_smash"):
        dur = 0.62
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(197)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = math.exp(-t * 9.5)
            crack = 0.62 * rng.uniform(-1.0, 1.0) * math.exp(-t * 32.0)
            boom = 0.78 * math.sin(2.0 * math.pi * (102.0 * math.exp(-t * 10.0) + 32.0) * t)
            samples.append(math.tanh(1.8 * (boom + crack) * env))
        return _write_stereo_wav(out_wav, samples)

    if k == "arena_bell":
        dur = 1.6
        n = int(SAMPLE_RATE * dur)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = math.exp(-t * 2.4)
            s = (
                0.38 * math.sin(2.0 * math.pi * 660.0 * t)
                + 0.28 * math.sin(2.0 * math.pi * 1324.0 * t)
                + 0.18 * math.sin(2.0 * math.pi * 1995.0 * t)
                + 0.14 * math.sin(2.0 * math.pi * 2652.0 * t)
            )
            samples.append(s * env)
        return _write_stereo_wav(out_wav, samples)

    if k == "compass_click":
        dur = 0.08
        n = int(SAMPLE_RATE * dur)
        samples = [
            0.48 * math.exp(-(i / SAMPLE_RATE) * 95.0) * (math.sin(2.0 * math.pi * 2400.0 * (i / SAMPLE_RATE)) + 0.5 * math.sin(2.0 * math.pi * 3800.0 * (i / SAMPLE_RATE)))
            for i in range(n)
        ]
        return _write_stereo_wav(out_wav, samples)

    if k == "kneel_thud":
        dur = 0.72
        n = int(SAMPLE_RATE * dur)
        samples, phase = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            f = 92.0 * math.exp(-t * 7.5) + 28.0
            phase += 2.0 * math.pi * f / SAMPLE_RATE
            samples.append(math.tanh(2.2 * math.sin(phase) * math.exp(-t * 5.2)) * 0.85)
        return _write_stereo_wav(out_wav, samples)

    if k == "piano_sting":
        dur = 2.0
        n = int(SAMPLE_RATE * dur)
        freqs = [146.83, 220.0, 293.66, 349.23]
        samples = [
            math.exp(-(i / SAMPLE_RATE) * 1.9) * sum(math.sin(2.0 * math.pi * f * (i / SAMPLE_RATE)) for f in freqs) / 4.2
            for i in range(n)
        ]
        return _write_stereo_wav(out_wav, samples)

    if k == "radio_static":
        # Crisp walkie-talkie squelch open + static crackle
        dur = 0.52
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(211)
        samples, lp = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            env = (0.35 + 0.65 * math.exp(-t * 10.0)) * (1.0 - max(0.0, (t - 0.44) / 0.08))
            chirp = 0.35 * math.exp(-t * 48.0) * math.sin(2.0 * math.pi * 1680.0 * t)
            lp = lp + 0.32 * (rng.uniform(-1.0, 1.0) - lp)
            samples.append(math.tanh(1.6 * (chirp + lp * 0.45 * env)))
        return _write_stereo_wav(out_wav, samples)

    if k == "bronze_bell":
        # Deep majestic European town bell toll!
        dur = 2.6
        n = int(SAMPLE_RATE * dur)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            env = math.exp(-t * 1.45) * min(1.0, t / 0.015)
            s = (
                0.42 * math.sin(2.0 * math.pi * 220.0 * t)
                + 0.30 * math.sin(2.0 * math.pi * 440.0 * t)
                + 0.22 * math.sin(2.0 * math.pi * 523.25 * t)
                + 0.16 * math.sin(2.0 * math.pi * 659.25 * t)
                + 0.10 * math.sin(2.0 * math.pi * 884.0 * t)
            )
            samples.append(s * env * 0.92)
        return _write_stereo_wav(out_wav, samples)

    if k == "wind_howl":
        dur = 2.4
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(223)
        samples, lp = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = t / dur
            env = math.sin(math.pi * p) ** 0.85
            alpha = 0.04 + 0.12 * (0.5 + 0.5 * math.sin(2.0 * math.pi * 0.9 * t))
            lp = lp + alpha * (rng.uniform(-1.0, 1.0) - lp)
            whistle = 0.08 * math.sin(2.0 * math.pi * (380.0 + 160.0 * math.sin(2.0 * math.pi * 0.5 * t)) * t)
            samples.append((lp * 0.72 + whistle) * env * 0.75)
        return _write_stereo_wav(out_wav, samples)

    if k == "glass_crack":
        # Sharp high-frequency shatter/crack + booming structural groan
        dur = 1.15
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(229)
        samples = []
        for i in range(n):
            t = i / SAMPLE_RATE
            snap = 0.82 * math.exp(-t * 36.0) * rng.uniform(-1.0, 1.0)
            shards = (
                0.30 * math.exp(-t * 14.0) * math.sin(2.0 * math.pi * 3420.0 * t)
                + 0.25 * math.exp(-max(0.0, t - 0.05) * 18.0) * (math.sin(2.0 * math.pi * 4890.0 * t) if t > 0.05 else 0.0)
                + 0.22 * math.exp(-max(0.0, t - 0.11) * 15.0) * (math.sin(2.0 * math.pi * 2780.0 * t) if t > 0.11 else 0.0)
            )
            groan = 0.55 * math.exp(-t * 3.8) * math.sin(2.0 * math.pi * (86.0 * math.exp(-t * 4.0) + 32.0) * t)
            samples.append(math.tanh(1.7 * (snap + shards + groan)))
        return _write_stereo_wav(out_wav, samples)

    if k == "air_rush":
        dur = 2.0
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(239)
        samples, lp = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = t / dur
            env = min(1.0, t / 0.18) * (1.0 - max(0.0, (p - 0.72) / 0.28))
            lp = lp + (0.08 + 0.34 * p) * (rng.uniform(-1.0, 1.0) - lp)
            samples.append(math.tanh(1.6 * lp) * env * 0.82)
        return _write_stereo_wav(out_wav, samples)

    if k == "ocean_swell":
        dur = 2.4
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(241)
        samples, lp = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            p = t / dur
            env = math.sin(math.pi * p) ** 0.7
            lp = lp + 0.065 * (rng.uniform(-1.0, 1.0) - lp)
            samples.append(lp * env * 0.72)
        return _write_stereo_wav(out_wav, samples)

    if k == "bass_drop":
        dur = 1.45
        n = int(SAMPLE_RATE * dur)
        samples, phase = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            f = 155.0 * math.exp(-t * 4.2) + 34.0
            phase += 2.0 * math.pi * f / SAMPLE_RATE
            env = math.exp(-t * 2.5)
            samples.append(math.tanh(2.4 * math.sin(phase)) * env * 0.9)
        return _write_stereo_wav(out_wav, samples)

    if k == "thunder":
        dur = 2.2
        n = int(SAMPLE_RATE * dur)
        rng = random.Random(73)
        samples, lp = [], 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            env = min(1.0, t / 0.08) * math.exp(-t * 1.45) * (0.7 + 0.3 * math.sin(2.0 * math.pi * 4.2 * t))
            lp = lp + 0.055 * (rng.uniform(-1.0, 1.0) - lp)
            samples.append(math.tanh(2.4 * lp) * env * 0.85)
        return _write_stereo_wav(out_wav, samples)

    # Default: boom / vine_boom
    dur = 1.05
    n = int(SAMPLE_RATE * dur)
    samples, phase = [], 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        freq = 128.0 * math.exp(-t * 4.8) + 32.0
        phase += 2.0 * math.pi * freq / SAMPLE_RATE
        env = math.exp(-t * 3.4)
        samples.append(0.74 * env * math.tanh(1.8 * math.sin(phase)))
    return _write_stereo_wav(out_wav, samples)


def mix_audio_track(
    voice_wav: Path,
    out_wav: Path,
    duration: float,
    mood: str = "tension_arc",
    music_volume: float = 0.24,
    sfx_events: Optional[List[dict]] = None,
    silence_windows: Optional[List[Tuple[float, float, float]]] = None,
    pull_windows: Optional[List[Tuple[float, float, float]]] = None,
    drop_at: Optional[float] = None,
    work_dir: Optional[Path] = None,
) -> Path:
    """Mix voiceover + ducked tension-arc/phonk/epic music bed + layered word-synced SFX cues."""
    tmp = work_dir or out_wav.parent
    tmp.mkdir(parents=True, exist_ok=True)
    music_wav = generate_music_bed(
        tmp / "bgm_bed.wav",
        duration=duration,
        mood=mood,
        silence_windows=silence_windows,
        pull_windows=pull_windows,
        drop_at=drop_at,
    )

    inputs = ["-i", str(voice_wav), "-i", str(music_wav)]
    filter_parts = [
        "[0:a]aresample=44100,volume=1.10,asplit=2[voice][vside]",
        f"[1:a]aresample=44100,volume={music_volume:.3f}[bgm_raw]",
        # Gentle automatic ducking so music breathes cleanly underneath dialogue
        "[bgm_raw][vside]sidechaincompress=threshold=0.04:ratio=3.5:attack=25:release=320[bgm]",
    ]
    mix_labels = ["[voice]", "[bgm]"]

    sfx_cache: dict[str, Path] = {}
    if sfx_events:
        for idx, ev in enumerate(sfx_events):
            kind = str(ev.get("kind", "boom")).lower().strip()
            at_ms = max(0, int(float(ev.get("time", 0.0)) * 1000))
            gain = float(ev.get("volume", 0.58))
            if kind not in sfx_cache:
                custom = _find_custom_sfx(kind)
                if custom is not None:
                    sfx_cache[kind] = custom
                else:
                    sfx_cache[kind] = generate_sfx_wav(tmp / f"sfx_{kind}.wav", kind=kind)
            in_idx = len(inputs) // 2
            inputs.extend(["-i", str(sfx_cache[kind])])
            lbl = f"sfx{idx}"
            filter_parts.append(
                f"[{in_idx}:a]aresample=44100,volume={gain:.3f},adelay={at_ms}|{at_ms}[{lbl}]"
            )
            mix_labels.append(f"[{lbl}]")

    n_mix = len(mix_labels)
    filter_parts.append(
        f"{''.join(mix_labels)}amix=inputs={n_mix}:duration=first:dropout_transition=2:normalize=0,"
        "loudnorm=I=-14.5:TP=-1.5:LRA=11,aresample=44100[outa]"
    )

    cmd = [
        "ffmpeg",
        "-y",
        *inputs,
        "-filter_complex",
        ";".join(filter_parts),
        "-map",
        "[outa]",
        "-t",
        f"{duration:.3f}",
        "-ar",
        "44100",
        "-c:a",
        "pcm_s16le",
        str(out_wav),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return out_wav
