from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import List, Optional

from audio_mix import mix_audio_track
from captions import build_ass_subtitles
from tts_engine import probe_duration, synthesize_segments


def _ffmpeg_escape_sub_path(path: Path) -> str:
    # FFmpeg subtitles filter on Windows needs forward slashes and escaped drive colon
    return path.resolve().as_posix().replace(":", r"\:")


def _download_bg_video(url: str, dest: Path, max_seconds: int = 90) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "yt-dlp",
        "-f",
        "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best",
        "--merge-output-format",
        "mp4",
        "--download-sections",
        f"*0-{max_seconds}",
        "-o",
        str(dest),
        url,
    ]
    print(f"[bg] Downloading gameplay clip via yt-dlp: {url}", flush=True)
    subprocess.run(cmd, check=True)
    return dest


def _prepare_gameplay_bg(
    bg_video: Path,
    out_mp4: Path,
    duration: float,
    width: int = 1080,
    height: int = 1920,
    fps: int = 30,
    start_offset: float = 0.0,
    dim_alpha: float = 0.06,
) -> Path:
    """Loop/trim and smart-crop any gameplay clip into clean 9:16 Reels background."""
    bg_dur = probe_duration(bg_video)
    use_offset = max(0.0, min(start_offset, max(0.0, bg_dur - 1.0)))

    # Scale to cover 1080x1920, center-crop, subtle darken for crisp caption readability
    vf = (
        f"scale={width}:{height}:force_original_aspect_ratio=increase,"
        f"crop={width}:{height},"
        f"eq=brightness=-{dim_alpha:.2f}:saturation=1.12,"
        f"fps={fps},setsar=1"
    )
    cmd = [
        "ffmpeg",
        "-y",
        "-stream_loop",
        "-1",
        "-ss",
        f"{use_offset:.2f}",
        "-i",
        str(bg_video),
        "-t",
        f"{duration:.3f}",
        "-an",
        "-vf",
        vf,
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return out_mp4


def _collect_sfx_events(story_segments: List[dict], seg_audios, auto_sfx: bool = True) -> List[dict]:
    events: List[dict] = []
    prev_theme: Optional[str] = None
    for idx, (raw_seg, aud) in enumerate(zip(story_segments, seg_audios)):
        # Explicit single SFX (backwards-compatible)
        sfx_kind = raw_seg.get("sfx")
        if sfx_kind:
            events.append(
                {
                    "kind": sfx_kind,
                    "time": max(0.0, aud.start + float(raw_seg.get("sfx_offset", 0.0))),
                    "volume": float(raw_seg.get("sfx_volume", 0.58)),
                }
            )
        # Layered multi-SFX list per beat
        for item in raw_seg.get("sfx_list", []) or []:
            if isinstance(item, dict) and item.get("kind"):
                offset = float(item.get("offset", 0.0))
                if item.get("anchor") == "end":
                    t = aud.end + offset
                else:
                    t = aud.start + offset
                events.append(
                    {
                        "kind": str(item["kind"]),
                        "time": max(0.0, t),
                        "volume": float(item.get("volume", 0.55)),
                    }
                )
        # Word-synced SFX triggers (hit the EXACT millisecond a word is spoken!)
        for item in raw_seg.get("sfx_on_word", []) or []:
            if not (isinstance(item, dict) and item.get("word") and item.get("kind")):
                continue
            needle = str(item["word"]).lower().strip(".,!?;:\"'—-")
            offset = float(item.get("offset", 0.0))
            vol = float(item.get("volume", 0.58))
            match_all = bool(item.get("all", False))
            for w in aud.words:
                clean_w = w.text.lower().strip(".,!?;:\"'—-")
                if clean_w == needle or (len(needle) >= 4 and needle in clean_w):
                    events.append(
                        {
                            "kind": str(item["kind"]),
                            "time": max(0.0, w.start + offset),
                            "volume": vol,
                        }
                    )
                    if not match_all:
                        break
        # Automatic UI / scene-transition SFX cues
        if auto_sfx and raw_seg.get("auto_sfx", True):
            cur_theme = raw_seg.get("theme")
            if idx > 0 and cur_theme and prev_theme and cur_theme != prev_theme:
                events.append({"kind": "whoosh", "time": max(0.0, aud.start - 0.06), "volume": 0.42})
            if raw_seg.get("chat"):
                events.append({"kind": "chat_pop", "time": aud.start + 0.20, "volume": 0.42})
            if raw_seg.get("dialog"):
                events.append({"kind": "error_beep", "time": aud.start + 0.06, "volume": 0.48})
            prev_theme = cur_theme or prev_theme
    return events


def _collect_silence_windows(story_segments: List[dict], seg_audios) -> List[tuple[float, float, float]]:
    windows: List[tuple[float, float, float]] = []
    for raw_seg, aud in zip(story_segments, seg_audios):
        if raw_seg.get("music_cut"):
            pad_pre = float(raw_seg.get("music_cut_pad_pre", raw_seg.get("music_cut_pad", 0.10)))
            pad_post = float(raw_seg.get("music_cut_pad_post", raw_seg.get("music_cut_pad", 0.12)))
            floor = float(raw_seg.get("music_cut_floor", 0.0))
            windows.append((max(0.0, aud.start - pad_pre), aud.end + pad_post, floor))
    return windows


def _collect_pull_windows(story_segments: List[dict], seg_audios) -> List[tuple[float, float, float]]:
    windows: List[tuple[float, float, float]] = []
    for raw_seg, aud in zip(story_segments, seg_audios):
        if raw_seg.get("music_pull"):
            pad = float(raw_seg.get("music_pull_pad", 0.18))
            floor = float(raw_seg.get("music_pull_floor", 0.10))
            windows.append((max(0.0, aud.start - pad), aud.end + pad, floor))
    return windows


def _find_drop_at(story_segments: List[dict], seg_audios) -> Optional[float]:
    for raw_seg, aud in zip(story_segments, seg_audios):
        if raw_seg.get("drop_start"):
            return max(0.0, aud.start + float(raw_seg.get("drop_offset", 0.0)))
    return None


def _load_story_with_profile(story_path: Path) -> dict:
    raw = json.loads(story_path.read_text(encoding="utf-8"))
    prof_name = str(raw.get("profile", "")).strip()
    if not prof_name:
        return raw
    prof_path = Path(__file__).resolve().parent / "profiles" / f"{prof_name}.json"
    if not prof_path.exists():
        print(f"[profile] Warning: profile '{prof_name}' not found at {prof_path}; using story defaults.", flush=True)
        return raw
    prof = json.loads(prof_path.read_text(encoding="utf-8"))
    merged = dict(prof)
    for k, v in raw.items():
        if k == "speakers" and isinstance(prof.get("speakers"), dict) and isinstance(v, dict):
            sp = dict(prof["speakers"])
            sp.update(v)
            merged["speakers"] = sp
        else:
            merged[k] = v
    print(f"[profile] Loaded blueprint '{prof_name}' ({prof.get('reference', 'custom')})", flush=True)
    return merged


def _write_post_metadata(story: dict, out_mp4: Path) -> Path:
    meta_txt = out_mp4.with_suffix(".post.txt")
    title = story.get("title", out_mp4.stem)
    caption = story.get("post_caption", story.get("hook", title))
    hashtags = story.get("hashtags", ["#roblox", "#robloxstory", "#storytime", "#reels", "#gaming"])
    content = (
        f"VIDEO: {out_mp4.name}\n"
        f"TITLE: {title}\n\n"
        f"CAPTION:\n{caption}\n\n"
        f"HASHTAGS:\n{' '.join(hashtags)}\n"
    )
    meta_txt.write_text(content, encoding="utf-8")
    return meta_txt


def build_reel(
    story_path: Path,
    mode: str,
    out_mp4: Path,
    bg_video: Optional[Path] = None,
    bg_url: Optional[str] = None,
    bg_start: float = 0.0,
    fps: int = 30,
    width: int = 1080,
    height: int = 1920,
    music_volume: Optional[float] = None,
    fast: bool = False,
    keep_temp: bool = False,
) -> Path:
    story = _load_story_with_profile(story_path)
    segments = story["segments"]
    voice = story.get("voice", "en-US-AndrewNeural")
    rate = story.get("rate", "+7%")
    pitch = story.get("pitch", "+0Hz")
    mood = story.get("mood", "tension_arc")
    m_vol = float(music_volume if music_volume is not None else story.get("music_volume", 0.24))
    tts_engine_pref = str(story.get("tts_engine", "edge-tts"))

    work_dir = out_mp4.parent / f".work_{out_mp4.stem}"
    work_dir.mkdir(parents=True, exist_ok=True)

    speakers = story.get("speakers")
    default_hl = story.get("highlight_color", "#FFE600")

    print(f"[1/4] Generating studio-warm voiceover ({'multi-voice' if speakers else voice}, engine={tts_engine_pref})...", flush=True)
    seg_audios, voice_wav, total_dur, engine_used = synthesize_segments(
        segments=segments,
        work_dir=work_dir,
        voice=voice,
        rate=rate,
        pitch=pitch,
        pause_s=float(story.get("pause_s", 0.09)),
        speakers=speakers,
        default_highlight_color=default_hl,
        preferred_engine=tts_engine_pref,
        trim_silence=bool(story.get("trim_silence", True)),
    )
    print(f"      Done via {engine_used} -> {total_dur:.2f}s across {len(seg_audios)} beats.", flush=True)

    sfx_events = _collect_sfx_events(segments, seg_audios, auto_sfx=bool(story.get("auto_sfx", True)))
    silence_windows = _collect_silence_windows(segments, seg_audios)
    pull_windows = _collect_pull_windows(segments, seg_audios)
    drop_at = _find_drop_at(segments, seg_audios)
    drop_msg = f", drop@{drop_at:.2f}s" if drop_at is not None else ""
    print(f"[2/4] Mixing voiceover + {mood} music bed (ducked{drop_msg}) + {len(sfx_events)} SFX cues...", flush=True)
    mixed_wav = mix_audio_track(
        voice_wav=voice_wav,
        out_wav=work_dir / "audio_mixed.wav",
        duration=total_dur,
        mood=mood,
        music_volume=m_vol,
        sfx_events=sfx_events,
        silence_windows=silence_windows,
        pull_windows=pull_windows,
        drop_at=drop_at,
        work_dir=work_dir,
    )

    print("[3/4] Generating synced word-level ASS captions...", flush=True)
    ass_path = build_ass_subtitles(
        segments=seg_audios,
        out_path=work_dir / "captions.ass",
        width=width,
        height=height,
        highlight_hex=story.get("highlight_color", "#FFE600"),
        text_hex=story.get("text_color", "#FFFFFF"),
        margin_v=int(story.get("margin_v", 420 if height == 1920 else int(height * 0.22))),
        font_size=int(story.get("font_size", 86 if height == 1920 else int(height * 0.045))),
        max_words_per_chunk=int(story.get("caption_words", 3)),
        hook_title=story.get("hook"),
        hook_duration=float(story.get("hook_duration", 2.8)),
        show_speaker_label=bool(story.get("show_speaker_label", bool(speakers))),
        caption_style=str(story.get("caption_style", "reels_pop")),
        font_name=str(story.get("font_name", "Arial Black")),
        emphasize_words=story.get("emphasize_words"),
    )

    base_mp4 = work_dir / "base_video.mp4"
    if mode == "3d":
        gl_scale = 0.67 if fast else 1.0
        print(f"[4/4] Rendering 3D blocky Roblox-style scene ({width}x{height} @ {fps}fps, gl_scale={gl_scale})...", flush=True)
        from render_3d import render_3d_video

        scene_segments = []
        for raw_seg, aud in zip(segments, seg_audios):
            sc = dict(raw_seg)
            sc["start"] = aud.start
            sc["end"] = aud.end + float(raw_seg.get("pause_after", story.get("pause_s", 0.14)))
            scene_segments.append(sc)
        scene_cfg = {
            "theme": story.get("theme", "scary_hallway"),
            "duration": total_dur,
            "player": story.get("player", {}),
            "friends": story.get("friends", []),
            "npc": story.get("npc", {}),
            "show_chat": story.get("show_chat", True),
            "show_nametags": story.get("show_nametags", True),
            "show_progress": story.get("show_progress", True),
            "show_vignette": story.get("show_vignette", True),
            "auto_cuts": story.get("auto_cuts", True),
            "anim_speed": float(story.get("anim_speed", 1.0)),
            "prop_type": str(story.get("prop_type", "dollar")),
            "segments": scene_segments,
        }
        render_3d_video(scene_cfg, base_mp4, fps=fps, width=width, height=height, gl_scale=gl_scale)
    elif mode == "gameplay":
        if bg_url:
            dl_target = work_dir / "bg_downloaded.mp4"
            bg_video = _download_bg_video(bg_url, dl_target, max_seconds=int(max(45, total_dur + 15)))
        if not bg_video or not bg_video.exists():
            raise ValueError("Gameplay mode requires --bg <video.mp4> or --bg-url <youtube-url>.")
        print(f"[4/4] Cropping & styling gameplay background ({bg_video.name})...", flush=True)
        _prepare_gameplay_bg(
            bg_video=bg_video,
            out_mp4=base_mp4,
            duration=total_dur,
            width=width,
            height=height,
            fps=fps,
            start_offset=bg_start,
            dim_alpha=float(story.get("bg_dim", 0.06)),
        )
    else:
        raise ValueError(f"Unknown mode: {mode}")

    print("[mux] Burning captions & encoding final Reels MP4...", flush=True)
    esc_ass = _ffmpeg_escape_sub_path(ass_path)
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    from render_3d import has_nvenc
    mux_vcodec = (
        ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", "23", "-b:v", "0"]
        if has_nvenc()
        else ["-c:v", "libx264", "-preset", "fast", "-crf", "22"]
    )
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(base_mp4),
            "-i",
            str(mixed_wav),
            "-vf",
            f"subtitles='{esc_ass}'",
            "-map",
            "0:v",
            "-map",
            "1:a",
            *mux_vcodec,
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "-shortest",
            str(out_mp4),
        ],
        check=True,
    )

    post_txt = _write_post_metadata(story, out_mp4)
    if not keep_temp:
        import shutil
        shutil.rmtree(work_dir, ignore_errors=True)

    print(f"\nDONE!\n  Video: {out_mp4}\n  Post:  {post_txt}", flush=True)
    return out_mp4


def main() -> None:
    parser = argparse.ArgumentParser(description="Zero-credit Instagram Reels story generator (3D code + Gameplay).")
    parser.add_argument("--story", required=True, help="Path to story JSON file.")
    parser.add_argument("--mode", choices=["3d", "gameplay"], default="3d", help="3d = Mode B (code Three.js), gameplay = Mode C (video bg).")
    parser.add_argument("--out", required=True, help="Output MP4 path.")
    parser.add_argument("--bg", help="Local gameplay background video (for --mode gameplay).")
    parser.add_argument("--bg-url", help="Optional public video URL downloaded via yt-dlp (for --mode gameplay).")
    parser.add_argument("--bg-start", type=float, default=0.0, help="Start offset in seconds for gameplay background.")
    parser.add_argument("--fps", type=int, default=30, help="Output FPS (default: 30).")
    parser.add_argument("--width", type=int, default=1080, help="Output width (default: 1080).")
    parser.add_argument("--height", type=int, default=1920, help="Output height (default: 1920).")
    parser.add_argument("--music-volume", type=float, default=None, help="Override music volume (0.0-1.0).")
    parser.add_argument("--fast", action="store_true", help="Fast 3D mode: renders WebGL at ~720x1280 with sharp 1080x1920 UI overlays.")
    parser.add_argument("--keep-temp", action="store_true", help="Keep intermediate TTS/ASS/base video files.")
    args = parser.parse_args()

    build_reel(
        story_path=Path(args.story),
        mode=args.mode,
        out_mp4=Path(args.out),
        bg_video=Path(args.bg) if args.bg else None,
        bg_url=args.bg_url,
        bg_start=args.bg_start,
        fps=args.fps,
        width=args.width,
        height=args.height,
        music_volume=args.music_volume,
        fast=args.fast,
        keep_temp=args.keep_temp,
    )


if __name__ == "__main__":
    main()
