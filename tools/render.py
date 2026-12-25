#!/usr/bin/env python3
"""
Lite Retro Pipeline CLI (tools/render.py)

Zero-dependency Python runner (Chrome + ffmpeg) for previewing and exporting
4-drum cotton-paper motion reels and high-res print posters:
  - `preview`      Serve locally over 127.0.0.1 and open a piece in the browser
  - `export`       Deterministic headless-Chrome MP4 export (30fps CFR H.264,
                   optional --sheet-fps 12 stepped press cadence, optional audio
                   and 2x2 QA contact sheet)
  - `poster`       High-res cotton-paper PNG export (poster / spread / square)
  - `beats`        Pure-numpy spectral-flux beat detector from an audio track
  - `prep-footage` Pre-stitch video clips into one MP4 for RetroFootage
"""

import argparse
import base64
import http.server
import json
import os
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parent


def resolve_chrome():
    env = os.environ.get("RETRO_CHROME")
    if env and Path(env).exists():
        return env
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        found = shutil.which(name)
        if found:
            return found
    candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for c in candidates:
        if Path(c).exists():
            return c
    return candidates[0]


CHROME = resolve_chrome()
FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"

FORMATS = {
    "square":   (1080, 1080),
    "reel":     (1080, 1350),
    "vertical": (1080, 1920),
    "wide":     (1920, 1080),
    "poster":   (1650, 2100),
    "spread":   (2550, 1650),
}


def chrome_flags(w, h, url, extra=None):
    flags = [CHROME, "--headless=new", "--disable-gpu-sandbox"]
    if sys.platform.startswith("linux"):
        flags.extend(["--no-sandbox", "--enable-unsafe-swiftshader"])
    if extra:
        flags.extend(extra)
    flags.extend([f"--window-size={w},{h}", "--hide-scrollbars", url])
    return flags


def resolve_serve_root(piece: Path):
    """Serves from REPO_ROOT when piece lives inside the repo, else piece.parent."""
    try:
        rel = piece.relative_to(REPO_ROOT)
        return REPO_ROOT, rel
    except ValueError:
        try:
            common = Path(os.path.commonpath([REPO_ROOT, piece.parent]))
            if common != Path(common.anchor):
                return common, piece.relative_to(common)
        except ValueError:
            pass
        return piece.parent, Path(piece.name)


def cmd_beats(args):
    """Pure-numpy spectral-band onset detector (kick + snare/flux)."""
    try:
        import numpy as np
    except ImportError:
        sys.exit("`beats` requires numpy: pip install numpy")

    audio = Path(args.audio).expanduser().resolve()
    if not audio.exists():
        sys.exit(f"Audio file not found: {audio}")

    sr = 22050
    cmd = [FFMPEG, "-v", "error"]
    if args.start > 0:
        cmd += ["-ss", str(args.start)]
    cmd += ["-i", str(audio)]
    if args.duration:
        cmd += ["-t", str(args.duration)]
    cmd += ["-ac", "1", "-ar", str(sr), "-f", "f32le", "pipe:1"]

    raw = subprocess.check_output(cmd)
    y = np.frombuffer(raw, dtype=np.float32)
    if len(y) < 2048:
        sys.exit("Audio clip too short to analyze.")

    win = 1024
    hop = 256
    frames = 1 + (len(y) - win) // hop
    hann = np.hanning(win).astype(np.float32)
    freqs = np.fft.rfftfreq(win, 1.0 / sr)
    kick_mask = (freqs >= 35) & (freqs <= 145)
    mid_mask = (freqs >= 180) & (freqs <= 2600)

    prev_mag = None
    kick_flux = np.zeros(frames, dtype=np.float32)
    mid_flux = np.zeros(frames, dtype=np.float32)

    for i in range(frames):
        seg = y[i * hop : i * hop + win] * hann
        mag = np.abs(np.fft.rfft(seg))
        if prev_mag is not None:
            diff = np.maximum(0.0, mag - prev_mag)
            kick_flux[i] = float(diff[kick_mask].sum())
            mid_flux[i] = float(diff[mid_mask].sum())
        prev_mag = mag

    def pick_peaks(flux, min_gap_sec, z_thresh):
        mu = float(flux.mean())
        sd = float(flux.std()) + 1e-6
        norm = (flux - mu) / sd
        min_gap = max(1, int(round(min_gap_sec * sr / hop)))
        peaks = []
        last = -min_gap
        for i in range(2, len(norm) - 2):
            if i - last < min_gap:
                continue
            if norm[i] >= z_thresh and norm[i] >= norm[i - 1] and norm[i] > norm[i + 1]:
                t = round(i * hop / sr, 3)
                strength = round(min(1.6, max(0.5, float(norm[i]) / (z_thresh * 1.4))), 2)
                peaks.append({"t": t, "strength": strength})
                last = i
        return peaks

    kicks = pick_peaks(kick_flux, args.min_gap, args.threshold)
    snares = pick_peaks(mid_flux, args.min_gap, args.threshold + 0.3)

    merged = [{"t": b["t"], "strength": b["strength"], "kind": "kick"} for b in kicks]
    for s in snares:
        if all(abs(s["t"] - m["t"]) > 0.08 for m in merged):
            merged.append({"t": s["t"], "strength": round(s["strength"] * 0.78, 2), "kind": "snare"})
    merged.sort(key=lambda x: x["t"])

    payload = {
        "note": "Beat sync computed via spectral band flux (kick 35-145Hz + mid 180-2600Hz).",
        "source": str(audio),
        "start": args.start,
        "duration": round(len(y) / sr, 3),
        "beats": merged,
    }
    if args.out:
        out_path = Path(args.out).expanduser().resolve()
        out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(f"Computed {len(merged)} beats ({len(kicks)} kicks) -> {out_path}")
    else:
        print(json.dumps(payload, indent=2))


def cmd_preview(args):
    piece = Path(args.piece).expanduser().resolve()
    if not piece.exists():
        sys.exit(f"Piece not found: {piece}")
    serve_dir, rel = resolve_serve_root(piece)

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(serve_dir), **kw)
        def log_message(self, *a):
            pass

    class ThreadedTCP(socketserver.ThreadingMixIn, socketserver.TCPServer):
        allow_reuse_address = True
        daemon_threads = True

    httpd = ThreadedTCP(("127.0.0.1", args.port), QuietHandler)
    port = httpd.server_address[1]
    url = f"http://127.0.0.1:{port}/{urllib.parse.quote(rel.as_posix())}"
    print(f"Serving {serve_dir} -> {url} (Ctrl+C to stop)")
    webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        httpd.shutdown()


def cmd_prep_footage(args):
    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    clips = manifest if isinstance(manifest, list) else manifest.get("clips", [])
    if not clips:
        sys.exit("No clips found in manifest.")

    w, h = FORMATS.get(args.format, (1080, 1080))
    tmp_dir = Path(tempfile.mkdtemp(prefix="retro_footage_"))
    try:
        parts = []
        for idx, c in enumerate(clips):
            src = Path(c["src"]).expanduser()
            if not src.is_absolute():
                src = (Path(args.manifest).resolve().parent / src).resolve()
            part = tmp_dir / f"clip_{idx:03d}.mp4"
            vf = (
                f"scale={w}:{h}:force_original_aspect_ratio=increase,"
                f"crop={w}:{h},fps=30,format=yuv420p"
            )
            cmd = [FFMPEG, "-y", "-loglevel", "error"]
            if c.get("start"):
                cmd += ["-ss", str(c["start"])]
            cmd += ["-i", str(src)]
            if c.get("dur"):
                cmd += ["-t", str(c["dur"])]
            cmd += ["-an", "-vf", vf, "-c:v", "libx264", "-preset", "fast", "-crf", "18", str(part)]
            subprocess.check_call(cmd)
            parts.append(part)

        concat_txt = tmp_dir / "concat.txt"
        concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in parts) + "\n", encoding="utf-8")
        out_path = Path(args.out).expanduser().resolve()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        subprocess.check_call([
            FFMPEG, "-y", "-loglevel", "error",
            "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-c:v", "libx264", "-preset", "fast", "-crf", "18",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an",
            str(out_path),
        ])
        print(f"Pre-stitched {len(parts)} clips -> {out_path}")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def make_qa_contact_sheet(tmp_dir, total_frames, qa_out):
    """Builds one compact 2x2 QA contact sheet from 4 key timestamps."""
    try:
        from PIL import Image
    except ImportError:
        print("Skipping --qa-out (install Pillow: pip install pillow)", file=sys.stderr)
        return

    picks = [
        0,
        max(0, int(total_frames * 0.30)),
        max(0, int(total_frames * 0.62)),
        max(0, total_frames - 1),
    ]
    imgs = []
    for fi in picks:
        p = Path(tmp_dir) / f"f_{fi:05d}.png"
        if p.exists():
            im = Image.open(p).convert("RGB")
            im.thumbnail((540, 675))
            imgs.append(im)
    if not imgs:
        return
    cw, ch = imgs[0].size
    sheet = Image.new("RGB", (cw * 2, ch * 2), (245, 242, 236))
    coords = [(0, 0), (cw, 0), (0, ch), (cw, ch)]
    for im, (x, y) in zip(imgs, coords):
        sheet.paste(im, (x, y))
    out_p = Path(qa_out).expanduser().resolve()
    out_p.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_p, quality=90)
    print(f"Saved 2x2 QA contact sheet -> {out_p}")


def cmd_export(args):
    piece = Path(args.piece).expanduser().resolve()
    if not piece.exists():
        sys.exit(f"Piece not found: {piece}")
    if not Path(CHROME).exists():
        sys.exit(f"Chrome not found at {CHROME} (set RETRO_CHROME env var to override)")

    w, h = FORMATS.get(args.format, FORMATS["reel"])
    export_fps = args.fps
    duration = float(args.duration)
    total_frames = max(1, int(round(duration * export_fps)))
    serve_dir, rel = resolve_serve_root(piece)

    tmp_dir = Path(tempfile.mkdtemp(prefix="retro_export_"))
    done_evt = threading.Event()
    stats = {"unique": 0, "dups": 0, "total": 0}

    class ExportHandler(http.server.SimpleHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(serve_dir), **kw)
        def log_message(self, *a):
            pass
        def _ok(self, body=b"ok", code=200):
            self.send_response(code)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if body:
                self.wfile.write(body)
        def do_POST(self):
            if self.path.startswith("/frame-b64/"):
                fi = int(self.path.split("/")[-1])
                length = int(self.headers.get("Content-Length", "0"))
                raw_b64 = self.rfile.read(length)
                (tmp_dir / f"f_{fi:05d}.png").write_bytes(base64.b64decode(raw_b64))
                stats["unique"] += 1
                stats["total"] += 1
                if stats["total"] % 60 == 0 or stats["total"] == total_frames:
                    print(f"  Captured {stats['total']}/{total_frames} ({stats['unique']} unique sheets)", flush=True)
                self._ok(b"ok")
            elif self.path.startswith("/frame/"):
                fi = int(self.path.split("/")[-1])
                length = int(self.headers.get("Content-Length", "0"))
                data = self.rfile.read(length)
                (tmp_dir / f"f_{fi:05d}.png").write_bytes(data)
                stats["unique"] += 1
                stats["total"] += 1
                if stats["total"] % 60 == 0 or stats["total"] == total_frames:
                    print(f"  Captured {stats['total']}/{total_frames} ({stats['unique']} unique sheets)", flush=True)
                self._ok(b"ok")
            elif self.path.startswith("/dup/"):
                parts = self.path.split("/")
                fi, src_fi = int(parts[-2]), int(parts[-1])
                src_p = tmp_dir / f"f_{src_fi:05d}.png"
                dst_p = tmp_dir / f"f_{fi:05d}.png"
                if src_p.exists():
                    try:
                        os.link(src_p, dst_p)
                    except OSError:
                        shutil.copy2(src_p, dst_p)
                stats["dups"] += 1
                stats["total"] += 1
                if stats["total"] % 60 == 0 or stats["total"] == total_frames:
                    print(f"  Captured {stats['total']}/{total_frames} ({stats['unique']} unique sheets)", flush=True)
                self._ok(b"ok")
            elif self.path == "/log":
                length = int(self.headers.get("Content-Length", "0"))
                msg = self.rfile.read(length).decode("utf-8", errors="replace")
                print(f"  [JS] {msg}", flush=True)
                self._ok(b"ok")
            elif self.path == "/done":
                self._ok(b"done")
                done_evt.set()
            else:
                self._ok(b"", code=404)
        def handle(self):
            try:
                super().handle()
            except (BrokenPipeError, ConnectionResetError):
                pass

    class ThreadedTCP(socketserver.ThreadingMixIn, socketserver.TCPServer):
        allow_reuse_address = True
        daemon_threads = True

    httpd = ThreadedTCP(("127.0.0.1", 0), ExportHandler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    qs = urllib.parse.urlencode({
        "export": "1",
        "clean": "1",
        "format": args.format,
        "layout": args.layout,
        "shade": args.shade,
        "fps": str(export_fps),
        "smooth": "0" if args.sheet_fps and args.sheet_fps < export_fps else "1",
        "sheetFps": str(args.sheet_fps or export_fps),
        "duration": str(duration),
        **({"seed": str(args.seed)} if args.seed is not None else {}),
        **({"variant": str(args.variant)} if args.variant is not None else {}),
    })
    url = f"http://127.0.0.1:{port}/{urllib.parse.quote(rel.as_posix())}?{qs}"
    cadence = "smooth" if not args.sheet_fps or args.sheet_fps >= export_fps else f"{args.sheet_fps}fps sheets"
    print(f"Launching headless Chrome {w}x{h} ({total_frames} frames @ {export_fps}fps, {cadence})...", flush=True)
    t0 = time.time()

    chrome = subprocess.Popen(
        chrome_flags(w, h, url, extra=["--autoplay-policy=no-user-gesture-required"]),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    try:
        finished = done_evt.wait(timeout=args.timeout)
    finally:
        chrome.terminate()
        try:
            chrome.wait(timeout=5)
        except subprocess.TimeoutExpired:
            chrome.kill()
        httpd.shutdown()

    try:
        if not finished or stats["total"] < total_frames:
            sys.exit(f"Export incomplete: captured {stats['total']}/{total_frames} frames.")

        print(f"Captured {stats['total']} frames ({stats['unique']} unique, {stats['dups']} held) in {time.time() - t0:.1f}s.", flush=True)

        if args.qa_out:
            make_qa_contact_sheet(tmp_dir, total_frames, args.qa_out)

        out_mp4 = Path(args.out).expanduser().resolve()
        out_mp4.parent.mkdir(parents=True, exist_ok=True)

        cmd = [
            FFMPEG, "-y", "-loglevel", "error",
            "-framerate", str(export_fps),
            "-i", str(tmp_dir / "f_%05d.png"),
        ]

        if args.audio:
            audio_p = Path(args.audio).expanduser().resolve()
            if args.audio_start > 0:
                cmd += ["-ss", str(args.audio_start)]
            cmd += ["-i", str(audio_p), "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "192k", "-shortest"]
        else:
            cmd += ["-an"]

        cmd += [
            "-t", str(duration),
            "-c:v", "libx264", "-preset", "medium", "-crf", "18",
            "-pix_fmt", "yuv420p", "-r", str(export_fps),
            "-movflags", "+faststart",
            str(out_mp4),
        ]
        subprocess.check_call(cmd)
        size_mb = out_mp4.stat().st_size / (1024 * 1024)
        print(f"Exported {out_mp4} ({size_mb:.2f} MB) in {time.time() - t0:.1f}s total.")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def cmd_poster(args):
    """Exports one high-res cotton-paper PNG still/poster/spread via headless Chrome."""
    piece = Path(args.piece).expanduser().resolve()
    if not piece.exists():
        sys.exit(f"Piece not found: {piece}")
    if not Path(CHROME).exists():
        sys.exit(f"Chrome not found at {CHROME} (set RETRO_CHROME env var to override)")

    w, h = FORMATS.get(args.format, FORMATS["poster"])
    serve_dir, rel = resolve_serve_root(piece)

    out_png = Path(args.out).expanduser().resolve()
    out_png.parent.mkdir(parents=True, exist_ok=True)
    done_evt = threading.Event()

    class StillHandler(http.server.SimpleHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(serve_dir), **kw)
        def log_message(self, *a):
            pass
        def _ok(self, body=b"ok", code=200):
            self.send_response(code)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if body:
                self.wfile.write(body)
        def do_POST(self):
            if self.path.startswith("/frame-b64/"):
                length = int(self.headers.get("Content-Length", "0"))
                raw_b64 = self.rfile.read(length)
                out_png.write_bytes(base64.b64decode(raw_b64))
                self._ok(b"ok")
            elif self.path.startswith("/frame/"):
                length = int(self.headers.get("Content-Length", "0"))
                out_png.write_bytes(self.rfile.read(length))
                self._ok(b"ok")
            elif self.path == "/log":
                length = int(self.headers.get("Content-Length", "0"))
                msg = self.rfile.read(length).decode("utf-8", errors="replace")
                print(f"  [JS] {msg}", flush=True)
                self._ok(b"ok")
            elif self.path == "/done":
                self._ok(b"done")
                done_evt.set()
            else:
                self._ok(b"ok")
        def handle(self):
            try:
                super().handle()
            except (BrokenPipeError, ConnectionResetError):
                pass

    class ThreadedTCP(socketserver.ThreadingMixIn, socketserver.TCPServer):
        allow_reuse_address = True
        daemon_threads = True

    httpd = ThreadedTCP(("127.0.0.1", 0), StillHandler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    qs = urllib.parse.urlencode({
        "export": "1",
        "still": "1",
        "clean": "1",
        "format": args.format,
        "layout": args.layout,
        "shade": args.shade,
        **({"t": str(args.t)} if args.t is not None else {}),
        **({"seed": str(args.seed)} if args.seed is not None else {}),
        **({"variant": str(args.variant)} if args.variant is not None else {}),
    })
    url = f"http://127.0.0.1:{port}/{urllib.parse.quote(rel.as_posix())}?{qs}"
    t0 = time.time()
    chrome = subprocess.Popen(
        chrome_flags(w, h, url),
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        ok = done_evt.wait(timeout=60)
    finally:
        chrome.terminate()
        try:
            chrome.wait(timeout=5)
        except subprocess.TimeoutExpired:
            chrome.kill()
        httpd.shutdown()

    if not ok or not out_png.exists():
        sys.exit("Poster export timed out or produced no PNG.")

    kb = out_png.stat().st_size / 1024
    print(f"Exported poster {out_png} ({w}x{h}, {kb:.0f} KB) in {time.time() - t0:.1f}s.")


def main():
    p = argparse.ArgumentParser(description="Lite Retro Pipeline CLI")
    sub = p.add_subparsers(dest="cmd", required=True)

    pb = sub.add_parser("beats", help="Compute spectral-flux beat timestamps from audio")
    pb.add_argument("audio")
    pb.add_argument("--start", type=float, default=0.0)
    pb.add_argument("--duration", type=float, default=None)
    pb.add_argument("--min-gap", type=float, default=0.22)
    pb.add_argument("--threshold", type=float, default=1.45)
    pb.add_argument("--out", default=None)
    pb.set_defaults(func=cmd_beats)

    pp = sub.add_parser("preview", help="Serve locally and open a piece in your browser")
    pp.add_argument("piece")
    pp.add_argument("--port", type=int, default=8788)
    pp.set_defaults(func=cmd_preview)

    pf = sub.add_parser("prep-footage", help="Pre-stitch video clips from a JSON manifest into one MP4")
    pf.add_argument("manifest")
    pf.add_argument("--out", required=True)
    pf.add_argument("--format", choices=list(FORMATS.keys()), default="reel")
    pf.set_defaults(func=cmd_prep_footage)

    pe = sub.add_parser("export", help="Deterministic headless-Chrome MP4 export")
    pe.add_argument("piece")
    pe.add_argument("--out", required=True)
    pe.add_argument("--format", choices=list(FORMATS.keys()), default="reel")
    pe.add_argument("--layout", choices=["full", "sheet"], default="full")
    pe.add_argument("--shade", choices=["hybrid", "printlines", "ascii"], default="hybrid")
    pe.add_argument("--duration", type=float, default=10.0)
    pe.add_argument("--fps", type=int, default=30)
    pe.add_argument("--sheet-fps", type=float, default=None, help="Optional stepped press cadence (e.g. 12); default is smooth full fps")
    pe.add_argument("--seed", type=int, default=None)
    pe.add_argument("--variant", type=int, default=None, help="Fixed paper stock index (0..5)")
    pe.add_argument("--audio", default=None)
    pe.add_argument("--audio-start", type=float, default=0.0)
    pe.add_argument("--qa-out", default=None)
    pe.add_argument("--timeout", type=int, default=240)
    pe.set_defaults(func=cmd_export)

    po = sub.add_parser("poster", help="Export one high-res cotton-paper PNG poster/diagram/spread")
    po.add_argument("piece")
    po.add_argument("--out", required=True)
    po.add_argument("--format", choices=list(FORMATS.keys()), default="poster")
    po.add_argument("--layout", choices=["full", "sheet"], default="full")
    po.add_argument("--shade", choices=["hybrid", "printlines", "ascii"], default="hybrid")
    po.add_argument("--t", type=float, default=None)
    po.add_argument("--seed", type=int, default=None)
    po.add_argument("--variant", type=int, default=None, help="Fixed paper stock index (0..5)")
    po.set_defaults(func=cmd_poster)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
