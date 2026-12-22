# Story Reels — Zero-Credit 9:16 Automated Reels Engine

Create **1080×1920 Instagram Reels / YouTube Shorts** using **100% free local code** — no AI video credits, no stock subscriptions, no editing timeline.

## Story Blueprints (`profiles/`)
Pick a strict `"profile"` per story JSON so each style stays faithful to its own pacing, captions, music arc, and vocal contrast:

- **`comedy_drop`** (`profiles/comedy_drop.json`) — Funny town-rule / running-gag Reel (`50–65s`, `~1.85s` cuts), single lowercase word captions with yellow ALL-CAPS chant pops, **`chant_burst`** layered rapid-fire triplets, dead-stop silence cuts, and **`phonk_drop`** 808 + cowbell beat drop.
- **`epic_saga`** (`profiles/epic_saga.json`) — Multi-voice fantasy / underdog Part 1 (`90–120s`, `~2.5s` cuts), single-word captions, **`epic_battle`** 3-act swelling score, booming pitch-dropped `master_deep` voice, cliffhanger riser.
- **`twist_30s`** (`profiles/twist_30s.json`) — Tight reversal twist (`28–35s`, `~1.9s` cuts), **`top_caps`** top-center 2–4 word ALL-CAPS captions, **`twist_tension`** piano-string pulse + `music_pull` into a close-mic **`whisper_twist`** final line.

## Features
- **Mode B (`--mode 3d`)** — Deterministic **3D blocky Roblox-style** animation rendered via offline Three.js r128 (`scene3d/vendor/three.min.js`) inside headless Microsoft Edge / Chrome, piped straight to FFmpeg.
  - **18 3D worlds:**
    - *Sky Tower:* `sky_lobby`, `sky_stairwell`, `sky_elevator`, `sky_office`, `sky_cafe`, `sky_escalator`, `sky_podium`, `sky_rooftop`
    - *Suburban / Town:* `huss_town`, `huss_street_rain`, `huss_flooded`, `huss_bedroom`, `brookhaven_day`, `brookhaven_street`
    - *Action / Horror:* `school_classroom`, `scary_hallway`, `obby_neon`, `lava_tower`
  - Extra avatars (`friends` + `actors`), animated blocky dogs, smartphone prop, raining 3D props (`dollar`, `pizza`, `coin`, `heart`), optional chat/nametags/dialogs/flashlight.
- **Mode C (`--mode gameplay`)** — Smart-crops any gameplay clip (`--bg video.mp4` or `--bg-url <url>`) to 9:16 with synced captions, voiceover, music bed, and SFX.
- **Vocal Contrast Engine (`tts_engine.py`)** — `edge-tts` with `WordBoundary` sync, studio EQ/compression chains, retry fallback, and named presets: `narrator_hype`, `narrator_story`, `rival_smug`, `master_deep`, `whisper_twist`, `chant_drop` + layered rapid-fire `chant_burst`.
- **Audio & Word-Synced SFX (`audio_mix.py`)** — Sidechain-ducked procedural music beds (`phonk_drop`, `epic_battle`, `twist_tension`, `tension_arc`, `upbeat`, `drama`), true `0.0` dead-stop silence cuts (`music_cut`), tension pulls (`music_pull`), `sfx_on_word` triggers, and 30+ built-in SFX. Drop optional CC0 `.wav`/`.mp3` files into `sfx/` to override any built-in sound automatically.
- **Captions (`captions.py`)** — `clean_word` (single lowercase word + chant pop), `top_caps` (top-center 2–4 word ALL-CAPS), and `reels_pop` (uppercase active-word color pop).
- **Instagram Graph API Publisher (`post_to_ig.py`)** — Reads `IG_USER_ID` and `IG_ACCESS_TOKEN` strictly from environment variables (never hardcoded).

## Requirements & Setup
- Python 3.12+
- `ffmpeg` and `ffprobe` on `PATH`
- Microsoft Edge or Google Chrome (for headless WebGL rendering in `--mode 3d`)

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## Quick Commands
```powershell
# Render a 3D Reel using the comedy_drop blueprint (--fast renders WebGL at ~720x1280 with crisp 1080x1920 overlays)
.\.venv\Scripts\python.exe make_reel.py `
  --mode 3d `
  --fast `
  --fps 24 `
  --story stories\floor_fifty_huss.json `
  --out output\floor_fifty_huss.mp4

# Gameplay background mode
.\.venv\Scripts\python.exe make_reel.py `
  --mode gameplay `
  --story stories\roblox_obby_tips.json `
  --bg "C:\path\to\gameplay.mp4" `
  --out output\gameplay_reel.mp4

# Dry-run Instagram Graph API publish check
$env:IG_USER_ID = "your_ig_user_id"
$env:IG_ACCESS_TOKEN = "your_long_lived_token"
.\.venv\Scripts\python.exe post_to_ig.py --video output\floor_fifty_huss.mp4 --dry-run
```

## Optional Real Foley (`sfx/`)
Place royalty-free / CC0 `.wav`, `.mp3`, `.ogg`, or `.m4a` files named after an SFX kind (e.g. `stair_step.wav`, `record_scratch.wav`, `elevator_ding.wav`, `dog_bark.wav`, `arena_bell.wav`, `crowd_cheer.wav`) inside `sfx/` to automatically override the built-in synth version.

## Project Layout
```text
story-reels/
  make_reel.py       # Unified CLI pipeline (3D + Gameplay)
  render_3d.py       # Headless Edge -> FFmpeg frame renderer
  tts_engine.py      # edge-tts + vocal presets + layered chant_burst
  audio_mix.py       # Music arcs, dead-stop cuts, sidechain ducking, SFX
  captions.py        # ASS captions (clean_word, top_caps, reels_pop)
  post_to_ig.py      # Official Meta Instagram Graph API v21.0 publisher
  profiles/          # comedy_drop, epic_saga, twist_30s blueprints
  scene3d/           # Three.js r128 renderer & 18 blocky 3D worlds
  stories/           # Ready-to-render story JSON scripts
  sfx/               # Optional local CC0 foley overrides
```
