from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Optional

from playwright.sync_api import sync_playwright


EDGE_CANDIDATES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
]


def find_browser_exe() -> Optional[str]:
    for path in EDGE_CANDIDATES:
        if Path(path).exists():
            return path
    return None


def render_3d_video(
    scene_config: dict,
    out_mp4: Path,
    fps: int = 30,
    width: int = 1080,
    height: int = 1920,
    jpeg_quality: int = 88,
    gl_scale: float = 1.0,
) -> Path:
    """Render deterministic Three.js frames in headless Edge and pipe straight to FFmpeg.

    Setting gl_scale=0.67 renders WebGL at ~720x1280 for ~2x speed while keeping
    HTML/CSS overlays (nametags, bubbles, chat, dialogs) sharp at native 1080x1920.
    """
    scene_dir = Path(__file__).resolve().parent / "scene3d"
    index_url = (scene_dir / "index.html").resolve().as_uri()
    duration = float(scene_config["duration"])
    total_frames = max(1, int(round(duration * fps)))

    cfg = dict(scene_config)
    cfg["width"] = width
    cfg["height"] = height
    cfg["gl_scale"] = gl_scale

    browser_exe = find_browser_exe()
    if not browser_exe:
        raise RuntimeError("No Microsoft Edge or Chrome executable found for headless 3D rendering.")

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg_cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-framerate",
        str(fps),
        "-i",
        "-",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-r",
        str(fps),
        str(out_mp4),
    ]

    ff = subprocess.Popen(
        ffmpeg_cmd,
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path=browser_exe,
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-unsafe-swiftshader",
                    "--ignore-gpu-blocklist",
                    "--disable-dev-shm-usage",
                    "--no-sandbox",
                ],
            )
            page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
            page.on("pageerror", lambda err: print(f"[3d pageerror] {err}", file=sys.stderr))
            page.goto(index_url, wait_until="load")
            page.evaluate("(cfg) => window.initStory(cfg)", cfg)

            assert ff.stdin is not None
            report_every = max(1, total_frames // 10)
            for i in range(total_frames):
                t = i / fps
                page.evaluate("(t) => window.renderAt(t)", t)
                jpg_bytes = page.screenshot(type="jpeg", quality=jpeg_quality)
                ff.stdin.write(jpg_bytes)
                if i % report_every == 0 or i == total_frames - 1:
                    pct = int((i + 1) * 100 / total_frames)
                    print(f"[3d] Rendered frame {i + 1}/{total_frames} ({pct}%)", flush=True)

            browser.close()
    finally:
        if ff.stdin:
            ff.stdin.close()
        stderr = ff.stderr.read().decode("utf-8", errors="replace") if ff.stderr else ""
        rc = ff.wait()
        if rc != 0:
            raise RuntimeError(f"FFmpeg 3D encode failed (exit {rc}):\n{stderr[-1500:]}")

    return out_mp4
