from __future__ import annotations

from pathlib import Path
from typing import List, Optional

from tts_engine import SegmentAudio, WordTiming


def _ass_time(seconds: float) -> str:
    s = max(0.0, seconds)
    h = int(s // 3600)
    m = int((s % 3600) // 60)
    sec = int(s % 60)
    cs = int(round((s - int(s)) * 100))
    if cs >= 100:
        cs = 0
        sec += 1
    if sec >= 60:
        sec = 0
        m += 1
    return f"{h}:{m:02d}:{sec:02d}.{cs:02d}"


def _hex_to_ass_bgr(hex_color: str, alpha: str = "00") -> str:
    """Convert #RRGGBB into ASS &HAABBGGRR& color."""
    clean = hex_color.lstrip("#")
    if len(clean) != 6:
        clean = "FFFFFF"
    r, g, b = clean[0:2], clean[2:4], clean[4:6]
    return f"&H{alpha}{b}{g}{r}&".upper()


def _escape_ass(text: str) -> str:
    return text.replace("{", "(").replace("}", ")").replace("\n", " ")


def _group_words(words: List[WordTiming], max_words: int = 3, max_chars: int = 18) -> List[List[WordTiming]]:
    groups: List[List[WordTiming]] = []
    cur: List[WordTiming] = []
    cur_len = 0

    for w in words:
        word_text = w.text.strip()
        if not word_text:
            continue
        add_len = len(word_text) + (1 if cur else 0)
        break_punct = cur and cur[-1].text.endswith((".", "!", "?", ",", ";", ":"))
        if cur and (len(cur) >= max_words or cur_len + add_len > max_chars or break_punct):
            groups.append(cur)
            cur = [w]
            cur_len = len(word_text)
        else:
            cur.append(w)
            cur_len += add_len
    if cur:
        groups.append(cur)
    return groups


def build_ass_subtitles(
    segments: List[SegmentAudio],
    out_path: Path,
    width: int = 1080,
    height: int = 1920,
    highlight_hex: str = "#FFE600",
    text_hex: str = "#FFFFFF",
    outline_hex: str = "#000000",
    margin_v: int = 420,
    font_name: str = "Arial Black",
    font_size: int = 86,
    max_words_per_chunk: int = 3,
    hook_title: Optional[str] = None,
    hook_duration: float = 2.8,
    show_speaker_label: bool = True,
    caption_style: str = "reels_pop",
    emphasize_words: Optional[List[str]] = None,
) -> Path:
    """Create ASS captions sized for 9:16 Reels.

    caption_style:
      - "reels_pop": bold uppercase multi-word chunk with active-word color pop
      - "clean_word": Refs 1 & 2 style — 1 lowercase bold white word, crisp black outline, slightly below center
                      (words in emphasize_words or chant segments pop ALL-CAPS with subtle punch!)
      - "top_caps": Ref 3 style — top-center 2-4 word ALL-CAPS white captions with crisp black outline
    """
    emph_set = {str(w).lower().strip(".,!?;:\"'—-") for w in (emphasize_words or []) if str(w).strip()}

    if caption_style == "top_caps":
        top_size = max(56, font_size)
        top_margin_v = margin_v if margin_v != 420 else int(height * 0.12)
        primary = _hex_to_ass_bgr(text_hex)
        outline = _hex_to_ass_bgr(outline_hex)
        header = f"""[Script Info]
Title: Story Reels Top Caps Captions
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
PlayResX: {width}
PlayResY: {height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: TopCap,{font_name},{top_size},{primary},{primary},{outline},&H80000000&,-1,0,0,0,100,100,1,0,1,6,3,8,80,80,{top_margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
        lines = []
        for seg in segments:
            groups = _group_words(seg.words, max_words=max(2, max_words_per_chunk), max_chars=24)
            for g in groups:
                if not g:
                    continue
                ev_start = g[0].start
                ev_end = max(ev_start + 0.18, g[-1].end + 0.08)
                txt = _escape_ass(" ".join(w.text.strip(".,;:\"'—-").upper() for w in g if w.text.strip()))
                if txt:
                    lines.append(f"Dialogue: 1,{_ass_time(ev_start)},{_ass_time(ev_end)},TopCap,,0,0,0,,{txt}")
        out_path.write_text(header + "\n".join(lines) + "\n", encoding="utf-8")
        return out_path

    if caption_style == "clean_yellow":
        # Dg_IibAxa38 style: bold rounded yellow/white centered single word, thick black outline
        cy_font = "Arial Black" if not font_name else font_name
        cy_size = max(72, font_size)
        cy_margin_v = margin_v if margin_v != 420 else int(height * 0.34)
        primary = _hex_to_ass_bgr(highlight_hex or "#FFE600")
        outline = _hex_to_ass_bgr(outline_hex)
        header = f"""[Script Info]
Title: Story Reels Clean Yellow Captions
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
PlayResX: {width}
PlayResY: {height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Yellow,{cy_font},{cy_size},{primary},{primary},{outline},&H90000000&,-1,0,0,0,100,100,0,0,1,7,3,2,60,60,{cy_margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
        lines = []
        for seg in segments:
            is_radio = seg.speaker in ("radio", "urgent")
            radio_col = _hex_to_ass_bgr(seg.speaker_color or ("#38BDF8" if seg.speaker == "radio" else "#FF4D5A"))
            for i, w in enumerate(seg.words):
                raw = w.text.strip(".,;:\"'—-")
                clean_key = raw.strip("!?").lower()
                if not clean_key:
                    continue
                ev_start = w.start
                if i + 1 < len(seg.words):
                    ev_end = max(ev_start + 0.06, seg.words[i + 1].start)
                else:
                    ev_end = max(ev_start + 0.14, w.end + 0.08)
                txt = _escape_ass(clean_key)
                if is_radio:
                    txt = f"{{\\c{radio_col}\\fscx108\\fscy108\\t(0,90,\\fscx100\\fscy100)}}{txt}"
                lines.append(f"Dialogue: 1,{_ass_time(ev_start)},{_ass_time(ev_end)},Yellow,,0,0,0,,{txt}")
        out_path.write_text(header + "\n".join(lines) + "\n", encoding="utf-8")
        return out_path

    if caption_style == "clean_word":
        clean_font = "Arial" if font_name == "Arial Black" else font_name
        clean_size = max(72, font_size)
        clean_margin_v = margin_v if margin_v != 420 else int(height * 0.36)
        primary = _hex_to_ass_bgr(text_hex)
        highlight = _hex_to_ass_bgr(highlight_hex)
        outline = _hex_to_ass_bgr(outline_hex)
        header = f"""[Script Info]
Title: Story Reels Clean Word Captions
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
PlayResX: {width}
PlayResY: {height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Clean,{clean_font},{clean_size},{primary},{primary},{outline},&H70000000&,-1,0,0,0,100,100,0,0,1,6,2,2,60,60,{clean_margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
        lines = []
        for seg in segments:
            is_chant_seg = seg.speaker == "chant"
            for i, w in enumerate(seg.words):
                raw_stripped = w.text.strip(".,;:\"'—-")
                clean_key = raw_stripped.strip("!?").lower()
                if not clean_key:
                    continue
                is_emph = is_chant_seg or (clean_key in emph_set)
                if is_emph:
                    txt = _escape_ass(raw_stripped.upper() if raw_stripped.endswith("!") else (clean_key.upper() + ("!" if is_chant_seg else "")))
                    txt = f"{{\\c{highlight}\\fscx118\\fscy118\\t(0,95,\\fscx106\\fscy106)}}{txt}"
                else:
                    txt = _escape_ass(clean_key)
                ev_start = w.start
                if i + 1 < len(seg.words):
                    ev_end = max(ev_start + 0.06, seg.words[i + 1].start)
                else:
                    ev_end = max(ev_start + 0.14, w.end + 0.08)
                lines.append(f"Dialogue: 1,{_ass_time(ev_start)},{_ass_time(ev_end)},Clean,,0,0,0,,{txt}")
        out_path.write_text(header + "\n".join(lines) + "\n", encoding="utf-8")
        return out_path

    primary = _hex_to_ass_bgr(text_hex)
    highlight = _hex_to_ass_bgr(highlight_hex)
    outline = _hex_to_ass_bgr(outline_hex)
    shadow_col = "&H88000000&"
    hook_bg = "&H44121218&"
    hook_border = _hex_to_ass_bgr(highlight_hex)
    speaker_margin_v = margin_v + int(font_size * 1.18)

    header = f"""[Script Info]
Title: Story Reels Auto Captions
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
PlayResX: {width}
PlayResY: {height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,{font_name},{font_size},{primary},{highlight},{outline},{shadow_col},-1,0,0,0,100,100,1,0,1,6,3,2,70,70,{margin_v},1
Style: Speaker,{font_name},{max(28, int(font_size * 0.44))},{highlight},{primary},{outline},{shadow_col},-1,0,0,0,100,100,2,0,1,4,2,2,70,70,{speaker_margin_v},1
Style: Hook,{font_name},{max(44, int(font_size * 0.62))},{primary},{highlight},{hook_border},{hook_bg},-1,0,0,0,100,100,1,0,3,10,0,8,90,90,275,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines: List[str] = []

    if hook_title:
        clean_hook = _escape_ass(hook_title.upper())
        # Keep hook card on screen cleanly during the opening seconds with fade-out
        lines.append(
            f"Dialogue: 2,{_ass_time(0.0)},{_ass_time(hook_duration)},Hook,,0,0,0,,"
            f"{{\\fad(120,280)\\bord12\\3c&H00121218&\\4c&H99000000&}}{clean_hook}"
        )

    for seg in segments:
        seg_hl_hex = (seg.speaker_color or highlight_hex).strip() or highlight_hex
        seg_hl = _hex_to_ass_bgr(seg_hl_hex)
        sp_label = (seg.speaker_name or "").strip()

        if show_speaker_label and sp_label and seg.speaker != "narrator":
            lines.append(
                f"Dialogue: 2,{_ass_time(seg.start)},{_ass_time(seg.end)},Speaker,,0,0,0,,"
                f"{{\\c{seg_hl}\\fad(80,80)}}{_escape_ass(sp_label.upper())}"
            )

        groups = _group_words(seg.words, max_words=max_words_per_chunk)
        for group in groups:
            if not group:
                continue
            for active_idx, active_word in enumerate(group):
                ev_start = active_word.start
                if active_idx + 1 < len(group):
                    ev_end = max(ev_start + 0.05, group[active_idx + 1].start)
                else:
                    ev_end = max(ev_start + 0.12, active_word.end + 0.06)

                parts: List[str] = []
                for j, w in enumerate(group):
                    wt = _escape_ass(w.text.upper())
                    if j == active_idx:
                        # Subtle punch-in highlight on the currently spoken word (speaker-colored)
                        parts.append(
                            f"{{\\c{seg_hl}\\fscx108\\fscy108\\t(0,80,\\fscx103\\fscy103)}}"
                            f"{wt}{{\\c{primary}\\fscx100\\fscy100}}"
                        )
                    else:
                        parts.append(wt)

                text_line = " ".join(parts)
                lines.append(
                    f"Dialogue: 1,{_ass_time(ev_start)},{_ass_time(ev_end)},Cap,,0,0,0,,{text_line}"
                )

    out_path.write_text(header + "\n".join(lines) + "\n", encoding="utf-8")
    return out_path
