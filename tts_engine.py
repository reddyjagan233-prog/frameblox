from __future__ import annotations

import asyncio
import inspect
import json
import re
import subprocess
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import List, Optional


# Verified expressive neural voices (with studio podcast vocal mastering chain)
DEFAULT_VOICE = "en-US-AndrewNeural"

# If a MultilingualNeural voice hits Microsoft's transient 1006 error, retry its standard Neural twin
VOICE_RETRY_MAP = {
    "en-US-AndrewMultilingualNeural": "en-US-AndrewNeural",
    "en-US-BrianMultilingualNeural": "en-US-BrianNeural",
    "en-US-AvaMultilingualNeural": "en-US-AvaNeural",
    "en-US-EmmaMultilingualNeural": "en-US-EmmaNeural",
}

# Named vocal contrast presets matched to our 3 Story Blueprints
VOICE_PRESETS = {
    "narrator_hype": {
        "voice": "en-US-AndrewNeural",
        "rate": "+12%",
        "pitch": "+1Hz",
        "fx": [
            "highpass=f=80",
            "equalizer=f=190:width_type=o:width=1.4:g=2.8",
            "equalizer=f=3400:width_type=o:width=1.5:g=2.4",
            "equalizer=f=6800:width_type=o:width=1.8:g=-2.0",
            "lowpass=f=13000",
            "acompressor=threshold=-20dB:ratio=3.0:attack=10:release=120:makeup=2.8",
        ],
    },
    "narrator_story": {
        "voice": "en-US-AndrewNeural",
        "rate": "+7%",
        "pitch": "+0Hz",
        "fx": [
            "highpass=f=75",
            "equalizer=f=185:width_type=o:width=1.4:g=2.5",
            "equalizer=f=3200:width_type=o:width=1.6:g=1.6",
            "equalizer=f=6800:width_type=o:width=1.8:g=-2.2",
            "lowpass=f=12500",
            "acompressor=threshold=-20dB:ratio=2.6:attack=12:release=140:makeup=2.2",
        ],
    },
    "rival_smug": {
        "voice": "en-US-GuyNeural",
        "rate": "+14%",
        "pitch": "+6Hz",
        "fx": [
            "highpass=f=130",
            "equalizer=f=240:width_type=o:width=1.4:g=-1.2",
            "equalizer=f=2800:width_type=o:width=1.4:g=3.2",
            "equalizer=f=6200:width_type=o:width=1.6:g=-1.5",
            "lowpass=f=12500",
            "acompressor=threshold=-19dB:ratio=3.2:attack=8:release=110:makeup=3.0",
        ],
    },
    "master_deep": {
        "voice": "en-US-ChristopherNeural",
        "rate": "-8%",
        "pitch": "-12Hz",
        # Pitch down slightly while preserving exact duration so WordBoundary stays locked
        "fx": [
            "asetrate=44100*0.86,aresample=44100,atempo=1.1628",
            "highpass=f=48",
            "equalizer=f=105:width_type=o:width=1.3:g=4.8",
            "equalizer=f=240:width_type=o:width=1.4:g=2.0",
            "equalizer=f=2800:width_type=o:width=1.5:g=1.8",
            "lowpass=f=9500",
            "acompressor=threshold=-21dB:ratio=3.4:attack=12:release=180:makeup=3.2",
            "aecho=0.8:0.75:45|90:0.22|0.12",
        ],
    },
    "whisper_twist": {
        "voice": "en-US-BrianNeural",
        "rate": "-10%",
        "pitch": "-4Hz",
        "fx": [
            "highpass=f=240",
            "equalizer=f=320:width_type=o:width=1.5:g=-3.0",
            "equalizer=f=4200:width_type=o:width=1.3:g=3.8",
            "equalizer=f=8500:width_type=o:width=1.4:g=2.2",
            "lowpass=f=11500",
            "acompressor=threshold=-24dB:ratio=3.5:attack=6:release=160:makeup=1.5",
            "volume=0.82",
        ],
    },
    "chant_drop": {
        "voice": "en-US-GuyNeural",
        "rate": "+30%",
        "pitch": "+16Hz",
        "fx": [
            "highpass=f=135",
            "equalizer=f=220:width_type=o:width=1.3:g=2.2",
            "equalizer=f=2800:width_type=o:width=1.3:g=4.6",
            "equalizer=f=6500:width_type=o:width=1.6:g=-0.8",
            "lowpass=f=13500",
            "acompressor=threshold=-18dB:ratio=4.4:attack=4:release=80:makeup=4.2",
            "volume=1.18",
        ],
    },
    "narrator_cinema": {
        "voice": "en-US-AndrewNeural",
        "rate": "+6%",
        "pitch": "-1Hz",
        "fx": [
            "highpass=f=68",
            "equalizer=f=165:width_type=o:width=1.3:g=3.2",
            "equalizer=f=3100:width_type=o:width=1.5:g=2.0",
            "equalizer=f=6800:width_type=o:width=1.8:g=-2.2",
            "lowpass=f=12800",
            "acompressor=threshold=-20dB:ratio=2.8:attack=11:release=150:makeup=2.6",
        ],
    },
    "radio_fx": {
        "voice": "en-US-ChristopherNeural",
        "rate": "-4%",
        "pitch": "-6Hz",
        # Authentic walkie-talkie radio filter: tight bandpass + grit + punch!
        "fx": [
            "highpass=f=380",
            "lowpass=f=3400",
            "equalizer=f=1500:width_type=o:width=1.2:g=4.2",
            "acrusher=level_in=1.2:level_out=0.9:bits=9:mode=log:aa=1",
            "acompressor=threshold=-22dB:ratio=4.5:attack=4:release=95:makeup=4.2",
            "aecho=0.7:0.5:22:0.16",
            "volume=1.12",
        ],
    },
    "shout_urgent": {
        "voice": "en-US-ChristopherNeural",
        "rate": "+16%",
        "pitch": "+8Hz",
        # Intense screaming-through-radio climax urgency!
        "fx": [
            "highpass=f=360",
            "lowpass=f=3600",
            "equalizer=f=2100:width_type=o:width=1.2:g=5.5",
            "acompressor=threshold=-20dB:ratio=5.2:attack=3:release=85:makeup=4.8",
            "volume=1.22",
        ],
    },
}


def _build_chant_burst(
    word: str,
    out_wav: Path,
    seg_dir: Path,
    idx: int,
    voice: str,
    rate: str,
    pitch: str,
    fx_chain: Optional[List[str]],
    groups: int = 2,
    per_group: int = 3,
    step_s: float = 0.20,
    group_gap_s: float = 0.37,
    layer_voice: Optional[str] = "en-US-AndrewNeural",
    layer_gain: float = 0.30,
) -> tuple[float, List[WordTiming]]:
    """Synthesize ONE tight crisp chant syllable (optionally doubled with a subtle lower chest
    voice) and assemble rapid-fire human-feeling bursts (e.g. 'huss-huss-huss! [breath] huss-huss-huss!')
    with exact pitch contour, soft body-pop transient, tanh limiter, subtle room slap, and per-hit
    WordBoundary timings so SFX & captions lock onto every single beat!
    """
    import math
    import struct
    import wave

    sr = 44100
    ch = 2
    clean_word = word.strip(".,!?;:\"'—-") or "huss"
    main_mp3 = seg_dir / f"chant_src_{idx:02d}.mp3"
    sub_mp3 = seg_dir / f"chant_sub_{idx:02d}.mp3"

    def _safe_tts(target_mp3: Path, v: str, r: str, p: str) -> None:
        try:
            asyncio.run(_edge_tts_segment(f"{clean_word}!", target_mp3, voice=v, rate=r, pitch=p))
        except Exception:
            alt_v = VOICE_RETRY_MAP.get(v, DEFAULT_VOICE)
            asyncio.run(_edge_tts_segment(f"{clean_word}!", target_mp3, voice=alt_v, rate=r, pitch=p))

    _safe_tts(main_mp3, voice, rate, pitch)
    use_layer = bool(layer_voice and layer_gain > 0.01)
    if use_layer:
        _safe_tts(sub_mp3, str(layer_voice), "+30%", "+0Hz")

    def _prep_hit(src_mp3: Path, dst_wav: Path, pratio: float, gain: float, trim_d: float = 0.19) -> List[int]:
        fx = [
            "silenceremove=start_periods=1:start_threshold=-34dB:start_silence=0.005",
            "areverse",
            "silenceremove=start_periods=1:start_threshold=-34dB:start_silence=0.012",
            "areverse",
            "highpass=f=120",
            "equalizer=f=280:width_type=o:width=1.3:g=2.4",
            "equalizer=f=2600:width_type=o:width=1.2:g=4.5",
            "equalizer=f=5200:width_type=o:width=1.4:g=2.0",
            "acompressor=threshold=-18dB:ratio=4.6:attack=3:release=70:makeup=4.2",
            f"asetrate={int(sr * pratio)},aresample={sr},atempo={1.0 / pratio:.4f}",
            f"atrim=0:{trim_d:.3f}",
            f"afade=t=out:st={max(0.05, trim_d - 0.055):.3f}:d=0.055",
            f"volume={gain:.3f}",
        ]
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error", "-i", str(src_mp3),
                "-af", ",".join(fx),
                "-ar", str(sr), "-ac", str(ch), "-c:a", "pcm_s16le",
                str(dst_wav),
            ],
            check=True,
        )
        with wave.open(str(dst_wav), "rb") as wf:
            raw = wf.readframes(wf.getnframes())
            return list(struct.unpack(f"<{len(raw) // 2}h", raw))

    hit_times: List[float] = []
    cursor = 0.0
    for g_i in range(max(1, groups)):
        for _ in range(max(1, per_group)):
            hit_times.append(cursor)
            cursor += step_s
        if g_i < groups - 1:
            cursor += group_gap_s
    total_dur = cursor + 0.14
    total_frames = int(total_dur * sr)
    mix_buf = [0.0] * (total_frames * ch)

    base_ratios = [1.03, 1.07, 1.09]
    words: List[WordTiming] = []
    for h_i, ht in enumerate(hit_times):
        grp = h_i // max(1, per_group)
        pr = base_ratios[h_i % len(base_ratios)] * (1.03 if grp >= 1 else 1.0)
        g = (0.96 + 0.04 * (h_i % max(1, per_group))) * (1.12 if grp >= 1 else 1.0)
        pos0 = int(ht * sr) * ch

        ms = _prep_hit(main_mp3, seg_dir / f"chant_m{idx:02d}_{h_i}.wav", pratio=pr, gain=g)
        for j, val in enumerate(ms):
            if pos0 + j < len(mix_buf):
                mix_buf[pos0 + j] += val

        if use_layer:
            ss = _prep_hit(sub_mp3, seg_dir / f"chant_s{idx:02d}_{h_i}.wav", pratio=pr * 0.97, gain=g * layer_gain)
            p_sub = pos0 + int(0.008 * sr) * ch
            for j, val in enumerate(ss):
                if p_sub + j < len(mix_buf):
                    mix_buf[p_sub + j] += val

        # Crisp subtle body-pop transient right on the vocal attack
        pop_n = int(0.045 * sr)
        for j in range(pop_n):
            lt = j / sr
            pop = 1900.0 * math.exp(-lt * 65.0) * math.sin(2.0 * math.pi * (125.0 * math.exp(-lt * 14.0) + 48.0) * lt) * (1.12 if grp >= 1 else 1.0)
            p_i = pos0 + j * ch
            if p_i + 1 < len(mix_buf):
                mix_buf[p_i] += pop
                mix_buf[p_i + 1] += pop

        words.append(
            WordTiming(
                text=f"{clean_word.upper()}!",
                start=ht,
                end=min(total_dur, ht + max(0.12, step_s * 0.9)),
            )
        )

    raw_mix_wav = seg_dir / f"chant_raw_{idx:02d}.wav"
    packed = struct.pack(
        f"<{len(mix_buf)}h",
        *[int(32000.0 * math.tanh(x / 30000.0)) for x in mix_buf],
    )
    with wave.open(str(raw_mix_wav), "wb") as wf:
        wf.setnchannels(ch)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(packed)

    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error", "-i", str(raw_mix_wav),
            "-af", "aecho=0.8:0.45:16:0.10",
            "-ar", str(sr), "-ac", str(ch), "-c:a", "pcm_s16le",
            str(out_wav),
        ],
        check=True,
    )
    return probe_duration(out_wav), words


@dataclass
class WordTiming:
    text: str
    start: float
    end: float


@dataclass
class SegmentAudio:
    index: int
    text: str
    audio_path: str
    start: float
    end: float
    duration: float
    words: List[WordTiming]
    speaker: str = "narrator"
    speaker_name: str = ""
    speaker_color: str = ""
    voice: str = DEFAULT_VOICE


def probe_duration(path: Path) -> float:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(path),
    ]
    out = subprocess.check_output(cmd, text=True).strip()
    return float(out)


def _estimate_word_timings(text: str, total_duration: float) -> List[WordTiming]:
    tokens = re.findall(r"\S+", text)
    if not tokens:
        return []
    weights = [max(1, len(re.sub(r"[^A-Za-z0-9]", "", t))) for t in tokens]
    weight_sum = sum(weights)
    words: List[WordTiming] = []
    cursor = 0.0
    for token, weight in zip(tokens, weights):
        dur = total_duration * (weight / weight_sum)
        words.append(WordTiming(text=token, start=cursor, end=cursor + dur))
        cursor += dur
    return words


def _detect_leading_silence(wav_path: Path, noise_db: str = "-42dB", min_dur: float = 0.04) -> float:
    """Measure initial silence so trimming dead air keeps WordBoundary timestamps accurate."""
    cmd = [
        "ffmpeg",
        "-i",
        str(wav_path),
        "-af",
        f"silencedetect=noise={noise_db}:d={min_dur}",
        "-f",
        "null",
        "-",
    ]
    res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    m_start = re.search(r"silence_start:\s*([0-9.]+)", res.stderr)
    m_end = re.search(r"silence_end:\s*([0-9.]+)", res.stderr)
    if m_start and m_end and float(m_start.group(1)) <= 0.03:
        return max(0.0, float(m_end.group(1)) - 0.025)
    return 0.0


def _polish_human_voice(
    src_audio: Path,
    dst_wav: Path,
    trim_silence: bool = True,
    fx_chain: Optional[List[str]] = None,
) -> tuple[float, float]:
    """Apply studio podcast vocal mastering (or preset character FX) + smart dead-air trim.

    Returns (final_duration_s, trimmed_head_s).
    """
    # Step 1: decode to raw 44.1kHz stereo WAV to inspect leading silence accurately
    raw_wav = dst_wav.with_suffix(".raw.wav")
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(src_audio),
            "-ar",
            "44100",
            "-ac",
            "2",
            "-c:a",
            "pcm_s16le",
            str(raw_wav),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    head_trim = _detect_leading_silence(raw_wav) if trim_silence else 0.0
    raw_dur = probe_duration(raw_wav)

    if fx_chain:
        vocal_chain = list(fx_chain)
    else:
        vocal_chain = [
            "highpass=f=75",
            "equalizer=f=185:width_type=o:width=1.4:g=2.5",
            "equalizer=f=3200:width_type=o:width=1.6:g=1.6",
            "equalizer=f=6800:width_type=o:width=1.8:g=-2.2",
            "lowpass=f=12500",
            "acompressor=threshold=-20dB:ratio=2.6:attack=12:release=140:makeup=2.2",
        ]
    if trim_silence:
        vocal_chain.extend(
            [
                # Trim trailing dead air cleanly without clipping consonant tails
                "areverse",
                "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.05",
                "areverse",
            ]
        )

    cmd = ["ffmpeg", "-y"]
    if head_trim > 0.02 and head_trim < max(0.05, raw_dur - 0.15):
        cmd.extend(["-ss", f"{head_trim:.4f}"])
    else:
        head_trim = 0.0

    cmd.extend(
        [
            "-i",
            str(raw_wav),
            "-af",
            ",".join(vocal_chain),
            "-ar",
            "44100",
            "-ac",
            "2",
            "-c:a",
            "pcm_s16le",
            str(dst_wav),
        ]
    )
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    raw_wav.unlink(missing_ok=True)
    return probe_duration(dst_wav), head_trim


async def _edge_tts_segment(
    text: str,
    out_mp3: Path,
    voice: str,
    rate: str = "+7%",
    pitch: str = "+0Hz",
) -> List[WordTiming]:
    import edge_tts

    kwargs = {"text": text, "voice": voice, "rate": rate, "pitch": pitch}
    sig = inspect.signature(edge_tts.Communicate.__init__)
    if "boundary" in sig.parameters:
        kwargs["boundary"] = "WordBoundary"

    comm = edge_tts.Communicate(**kwargs)
    words: List[WordTiming] = []
    audio_chunks: bytearray = bytearray()

    async for chunk in comm.stream():
        ctype = chunk.get("type")
        if ctype == "audio":
            audio_chunks.extend(chunk["data"])
        elif ctype == "WordBoundary":
            offset_s = float(chunk["offset"]) / 10_000_000.0
            dur_s = float(chunk["duration"]) / 10_000_000.0
            wtext = str(chunk["text"]).strip()
            if wtext:
                words.append(
                    WordTiming(
                        text=wtext,
                        start=offset_s,
                        end=offset_s + max(0.04, dur_s),
                    )
                )

    if not audio_chunks:
        raise RuntimeError("edge-tts returned empty audio stream")

    out_mp3.write_bytes(bytes(audio_chunks))
    if not words:
        words = _estimate_word_timings(text, probe_duration(out_mp3))
    return words


def _kokoro_tts_segment(
    text: str,
    out_wav: Path,
    voice: str = "af_heart",
    speed: float = 1.06,
) -> List[WordTiming]:
    """Optional offline Kokoro-82M neural TTS backend (requires kokoro-onnx + model files)."""
    from kokoro_onnx import Kokoro
    import soundfile as sf

    model_dir = Path(__file__).resolve().parent / "models" / "kokoro"
    model_path = model_dir / "kokoro-v1.0.onnx"
    voices_path = model_dir / "voices-v1.0.bin"
    if not (model_path.exists() and voices_path.exists()):
        raise FileNotFoundError(
            f"Kokoro model files missing in {model_dir}. "
            "Place kokoro-v1.0.onnx and voices-v1.0.bin there to use engine='kokoro'."
        )
    kokoro = Kokoro(str(model_path), str(voices_path))
    samples, sr = kokoro.create(text, voice=voice, speed=speed, lang="en-us")
    sf.write(str(out_wav), samples, sr)
    return _estimate_word_timings(text, probe_duration(out_wav))


def _windows_sapi_segment(text: str, out_mp3: Path, rate_num: int = 1) -> List[WordTiming]:
    out_wav = out_mp3.with_suffix(".sapi.wav")
    escaped_text = text.replace("'", "''")
    escaped_wav = str(out_wav).replace("'", "''")
    ps = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        f"$s.Rate = {int(rate_num)}; "
        f"$s.SetOutputToWaveFile('{escaped_wav}'); "
        f"$s.Speak('{escaped_text}'); "
        "$s.Dispose()"
    )
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(out_wav),
            "-ar",
            "44100",
            "-ac",
            "2",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            str(out_mp3),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    out_wav.unlink(missing_ok=True)
    return _estimate_word_timings(text, probe_duration(out_mp3))


def synthesize_segments(
    segments: List[dict],
    work_dir: Path,
    voice: str = DEFAULT_VOICE,
    rate: str = "+7%",
    pitch: str = "+0Hz",
    pause_s: float = 0.09,
    out_voice_wav: Optional[Path] = None,
    use_sapi_fallback: bool = True,
    speakers: Optional[dict] = None,
    default_highlight_color: str = "#FFE600",
    preferred_engine: str = "edge-tts",
    trim_silence: bool = True,
) -> tuple[List[SegmentAudio], Path, float, str]:
    """Synthesize story segments with natural human mastering & exact shifted word timings."""
    seg_dir = work_dir / "tts"
    seg_dir.mkdir(parents=True, exist_ok=True)
    speakers_map = speakers or {}

    engine_used = preferred_engine
    seg_results: List[SegmentAudio] = []
    concat_parts: List[Path] = []
    timeline = 0.0

    for idx, seg in enumerate(segments):
        text = seg["text"].strip()
        seg_speaker = str(seg.get("speaker", "narrator")).strip() or "narrator"
        sp_cfg = speakers_map.get(seg_speaker, {}) if isinstance(speakers_map, dict) else {}
        preset_name = str(seg.get("preset", sp_cfg.get("preset", ""))).strip()
        preset_cfg = VOICE_PRESETS.get(preset_name, {})
        seg_voice = str(seg.get("voice", sp_cfg.get("voice", preset_cfg.get("voice", voice))))
        seg_rate = str(seg.get("rate", sp_cfg.get("rate", preset_cfg.get("rate", rate))))
        seg_pitch = str(seg.get("pitch", sp_cfg.get("pitch", preset_cfg.get("pitch", pitch))))
        seg_fx = seg.get("fx") or sp_cfg.get("fx") or preset_cfg.get("fx")
        seg_sp_name = str(seg.get("speaker_name", sp_cfg.get("name", "" if seg_speaker == "narrator" else seg_speaker)))
        seg_sp_color = str(seg.get("speaker_color", sp_cfg.get("color", default_highlight_color)))

        seg_raw = seg_dir / f"seg_{idx:02d}.mp3"
        seg_wav = seg_dir / f"seg_{idx:02d}.wav"

        burst_cfg = seg.get("chant_burst")
        words: List[WordTiming]
        if isinstance(burst_cfg, dict):
            seg_dur, words = _build_chant_burst(
                word=str(burst_cfg.get("word", text.split()[0] if text.split() else "huss")),
                out_wav=seg_wav,
                seg_dir=seg_dir,
                idx=idx,
                voice=seg_voice,
                rate=str(burst_cfg.get("rate", seg_rate)),
                pitch=str(burst_cfg.get("pitch", seg_pitch)),
                fx_chain=seg_fx,
                groups=int(burst_cfg.get("groups", 2)),
                per_group=int(burst_cfg.get("per_group", 3)),
                step_s=float(burst_cfg.get("step_s", 0.20)),
                group_gap_s=float(burst_cfg.get("group_gap_s", 0.37)),
                layer_voice=burst_cfg.get("layer_voice", "en-US-AndrewNeural"),
                layer_gain=float(burst_cfg.get("layer_gain", 0.30)),
            )
            head_trim = 0.0
            engine_used = "edge-tts"
        else:
            try:
                if preferred_engine == "kokoro":
                    seg_raw = seg_dir / f"seg_{idx:02d}.kokoro.wav"
                    words = _kokoro_tts_segment(
                        text,
                        seg_raw,
                        voice=str(sp_cfg.get("kokoro_voice", "af_heart")),
                        speed=float(sp_cfg.get("kokoro_speed", 1.06)),
                    )
                else:
                    try:
                        words = asyncio.run(_edge_tts_segment(text, seg_raw, voice=seg_voice, rate=seg_rate, pitch=seg_pitch))
                    except Exception as first_err:
                        alt_voice = VOICE_RETRY_MAP.get(seg_voice, seg_voice)
                        print(f"[tts] Retrying seg {idx} with {alt_voice} after transient error...")
                        words = asyncio.run(_edge_tts_segment(text, seg_raw, voice=alt_voice, rate=seg_rate, pitch=seg_pitch))
                        seg_voice = alt_voice
                    engine_used = "edge-tts"
            except Exception as exc:
                if preferred_engine == "kokoro":
                    print(f"[tts] Kokoro unavailable ({exc}); falling back to expressive edge-tts Multilingual.")
                    seg_raw = seg_dir / f"seg_{idx:02d}.mp3"
                    try:
                        words = asyncio.run(_edge_tts_segment(text, seg_raw, voice=seg_voice, rate=seg_rate, pitch=seg_pitch))
                        engine_used = "edge-tts"
                        exc = None
                    except Exception as exc2:
                        exc = exc2
                if exc is not None:
                    if not use_sapi_fallback:
                        raise
                    print(f"[tts] edge-tts unavailable for segment {idx} ({exc}); falling back to Windows SAPI.")
                    engine_used = "windows-sapi"
                    words = _windows_sapi_segment(text, seg_raw, rate_num=1)

            seg_dur, head_trim = _polish_human_voice(
                seg_raw,
                seg_wav,
                trim_silence=trim_silence,
                fx_chain=seg_fx,
            )
        seg_pause = float(seg.get("pause_after", pause_s if idx < len(segments) - 1 else 0.30))

        shifted_words: List[WordTiming] = []
        for w in words:
            ws = max(0.0, w.start - head_trim)
            we = max(ws + 0.04, min(seg_dur, w.end - head_trim))
            shifted_words.append(WordTiming(text=w.text, start=timeline + ws, end=timeline + we))

        seg_results.append(
            SegmentAudio(
                index=idx,
                text=text,
                audio_path=str(seg_wav),
                start=timeline,
                end=timeline + seg_dur,
                duration=seg_dur,
                words=shifted_words,
                speaker=seg_speaker,
                speaker_name=seg_sp_name,
                speaker_color=seg_sp_color,
                voice=seg_voice,
            )
        )
        concat_parts.append(seg_wav)
        timeline += seg_dur

        if seg_pause > 0.01:
            sil_wav = seg_dir / f"sil_{idx:02d}.wav"
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "anullsrc=r=44100:cl=stereo",
                    "-t",
                    f"{seg_pause:.3f}",
                    "-c:a",
                    "pcm_s16le",
                    str(sil_wav),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            concat_parts.append(sil_wav)
            timeline += seg_pause

    concat_list = seg_dir / "concat.txt"
    concat_list.write_text(
        "\n".join(f"file '{p.resolve().as_posix()}'" for p in concat_parts),
        encoding="utf-8",
    )

    master_wav = out_voice_wav or (work_dir / "voice_master.wav")
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_list),
            "-c:a",
            "pcm_s16le",
            str(master_wav),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    total_dur = probe_duration(master_wav)

    meta_path = work_dir / "timings.json"
    meta_path.write_text(
        json.dumps(
            {
                "engine": engine_used,
                "voice": voice,
                "total_duration": total_dur,
                "segments": [asdict(s) for s in seg_results],
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    return seg_results, master_wav, total_dur, engine_used
