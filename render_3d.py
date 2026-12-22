from __future__ import annotations

import base64
import subprocess
import sys
import time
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


def has_nvenc() -> bool:
    try:
        res = subprocess.run(
            [
                "ffmpeg", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "testsrc=duration=0.2:size=256x256:rate=10",
                "-c:v", "h264_nvenc", "-f", "null", "-",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=6,
        )
        return res.returncode == 0
    except Exception:
        return False


def _can_use_direct_canvas(scene_config: dict) -> bool:
    """Use ultra-fast direct WebGL canvas capture when no HTML UI overlays are active."""
    if scene_config.get("show_chat") or scene_config.get("show_nametags"):
        return False
    if scene_config.get("show_progress") or scene_config.get("show_vignette"):
        return False
    for seg in scene_config.get("segments", []):
        if seg.get("dialog") or seg.get("bubble") or seg.get("badge") or seg.get("cut_fade") or seg.get("chat"):
            return False
    return True


def _launch_browser(p, browser_exe: str, use_gpu: bool):
    if use_gpu:
        args = [
            "--use-gl=angle",
            "--use-angle=d3d11",
            "--force_high_performance_gpu",
            "--enable-webgl",
            "--ignore-gpu-blocklist",
            "--disable-dev-shm-usage",
            "--no-sandbox",
        ]
    else:
        args = [
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist",
            "--disable-dev-shm-usage",
            "--no-sandbox",
        ]
    return p.chromium.launch(executable_path=browser_exe, headless=True, args=args)


def render_3d_video(
    scene_config: dict,
    out_mp4: Path,
    fps: int = 30,
    width: int = 1080,
    height: int = 1920,
    jpeg_quality: int = 92,
    gl_scale: float = 1.0,
    force_cpu: bool = False,
) -> Path:
    """Render deterministic Three.js frames using hardware GPU WebGL + NVENC when available
    (automatic SwiftShader + libx264 fallback on CPU-only machines).
    """
    scene_dir = Path(__file__).resolve().parent / "scene3d"
    index_url = (scene_dir / "index.html").resolve().as_uri()
    duration = float(scene_config["duration"])
    total_frames = max(1, int(round(duration * fps)))
    use_direct = _can_use_direct_canvas(scene_config) and gl_scale >= 0.99

    cfg = dict(scene_config)
    cfg["width"] = width
    cfg["height"] = height
    cfg["gl_scale"] = gl_scale

    browser_exe = find_browser_exe()
    if not browser_exe:
        raise RuntimeError("No Microsoft Edge or Chrome executable found for headless 3D rendering.")

    use_nvenc = (not force_cpu) and has_nvenc()
    vcodec_args = (
        ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", "23", "-b:v", "0"]
        if use_nvenc
        else ["-c:v", "libx264", "-preset", "fast", "-crf", "22"]
    )
    print(f"[3d] Encoder: {'h264_nvenc (GPU)' if use_nvenc else 'libx264 (CPU)'} | Capture: {'direct-canvas' if use_direct else 'screenshot'}", flush=True)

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
        *vcodec_args,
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

    t0 = time.time()
    try:
        with sync_playwright() as p:
            browser = None
            try:
                if not force_cpu:
                    browser = _launch_browser(p, browser_exe, use_gpu=True)
                    page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
                    page.on("pageerror", lambda err: print(f"[3d pageerror] {err}", file=sys.stderr))
                    page.goto(index_url, wait_until="load")
                    page.evaluate("(cfg) => window.initStory(cfg)", cfg)
                    gl_info = page.evaluate("() => window.getGLRenderer ? window.getGLRenderer() : 'gpu'")
                    print(f"[3d] WebGL Renderer: {gl_info}", flush=True)
                else:
                    raise RuntimeError("force_cpu requested")
            except Exception as exc:
                if browser:
                    try:
                        browser.close()
                    except Exception:
                        pass
                print(f"[3d] GPU WebGL unavailable ({exc}); falling back to CPU SwiftShader.", flush=True)
                browser = _launch_browser(p, browser_exe, use_gpu=False)
                page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
                page.on("pageerror", lambda err: print(f"[3d pageerror] {err}", file=sys.stderr))
                page.goto(index_url, wait_until="load")
                page.evaluate("(cfg) => window.initStory(cfg)", cfg)

            assert ff.stdin is not None
            report_every = max(1, total_frames // 10)
            q_float = max(0.5, min(0.98, jpeg_quality / 100.0))
            for i in range(total_frames):
                t = i / fps
                if use_direct:
                    b64 = page.evaluate("([t, q]) => window.renderFrameJpeg(t, q)", [t, q_float])
                    ff.stdin.write(base64.b64decode(b64))
                else:
                    page.evaluate("(t) => window.renderAt(t)", t)
                    ff.stdin.write(page.screenshot(type="jpeg", quality=jpeg_quality))
                if i % report_every == 0 or i == total_frames - 1:
                    pct = int((i + 1) * 100 / total_frames)
                    elapsed = max(0.1, time.time() - t0)
                    print(f"[3d] Rendered frame {i + 1}/{total_frames} ({pct}%) — {(i + 1) / elapsed:.1f} fps", flush=True)

            browser.close()
    finally:
        if ff.stdin:
            ff.stdin.close()
        stderr = ff.stderr.read().decode("utf-8", errors="replace") if ff.stderr else ""
        rc = ff.wait()
        if rc != 0:
            raise RuntimeError(f"FFmpeg 3D encode failed (exit {rc}):\n{stderr[-1500:]}")

    print(f"[3d] Finished {total_frames} frames in {time.time() - t0:.1f}s!", flush=True)
    return out_mp4
