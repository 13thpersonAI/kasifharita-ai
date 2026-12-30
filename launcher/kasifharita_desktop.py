"""KaşifHarita — Bağımsız Yerel Masaüstü Uygulaması Başlatıcısı (Standalone Launcher).

Tek tıkla (harici terminal veya IDE gerekmeden):
1. Yerel FastAPI + SQLite + Yazgı-TTS-1 ses motorunu tek süreçte (`127.0.0.1:8000`) başlatır
   ve derlenmiş üretim arayüzünü (`frontend/dist`) aynı kök üzerinden sunar.
2. Başlatma sırasında sade, markalı bir açılış ekranı (splash) gösterir.
3. Google Chrome veya Microsoft Edge'i adres çubuksuz yerel masaüstü penceresi (`--app=...`)
   modunda özel uygulama profiliyle açar.
4. Uygulama penceresi kapatıldığında yerel sunucuyu ve GPU belleğini otomatik temizler.
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path
from typing import Optional

REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
DIST_INDEX = REPO_ROOT / "frontend" / "dist" / "index.html"
ICON_PATH = Path(__file__).resolve().parent / "kasifharita.ico"
RUNTIME_DIR = REPO_ROOT / "data" / "runtime"
LOG_FILE = RUNTIME_DIR / "desktop_launcher.log"

DEFAULT_PORT = 8000
MAX_PORT = 8020
APP_WINDOW_WIDTH = 1366
APP_WINDOW_HEIGHT = 860


def _create_no_window_flag() -> int:
    return getattr(subprocess, "CREATE_NO_WINDOW", 0)


def _find_backend_python() -> Path:
    candidates = [
        BACKEND_DIR / ".venv" / "Scripts" / "python.exe",
        BACKEND_DIR / ".venv" / "bin" / "python",
    ]
    for c in candidates:
        if c.is_file():
            return c
    return Path(sys.executable)


def _http_get_json(url: str, timeout: float = 1.5) -> Optional[dict]:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None
    return None


def _is_kasifharita_running(port: int) -> bool:
    data = _http_get_json(f"http://127.0.0.1:{port}/api/v1/health", timeout=0.8)
    if not isinstance(data, dict):
        return False
    service = str(data.get("service", "")).lower()
    return data.get("status") == "ok" and ("kaşifharita" in service or "kasifharita" in service)


def _is_port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.3)
        return sock.connect_ex(("127.0.0.1", port)) != 0


def _choose_port() -> tuple[int, bool]:
    """Return (port, already_running)."""
    if _is_kasifharita_running(DEFAULT_PORT):
        return DEFAULT_PORT, True
    for port in range(DEFAULT_PORT, MAX_PORT + 1):
        if _is_port_free(port):
            return port, False
    raise RuntimeError(f"Uygun yerel port bulunamadı ({DEFAULT_PORT}-{MAX_PORT}).")


def _find_chromium_app_browser() -> Optional[Path]:
    """Locate Google Chrome or Microsoft Edge for native `--app=` desktop window mode."""
    program_files = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
    program_files_x86 = Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"))
    local_app_data = Path(os.environ.get("LOCALAPPDATA", ""))

    candidates = [
        program_files / "Google" / "Chrome" / "Application" / "chrome.exe",
        program_files_x86 / "Google" / "Chrome" / "Application" / "chrome.exe",
        local_app_data / "Google" / "Chrome" / "Application" / "chrome.exe",
        program_files_x86 / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        program_files / "Microsoft" / "Edge" / "Application" / "msedge.exe",
    ]
    for path in candidates:
        if path.is_file():
            return path
    for cmd in ("chrome", "msedge", "google-chrome", "chromium"):
        found = shutil.which(cmd)
        if found:
            return Path(found)
    return None


def _app_profile_dir() -> Path:
    base = Path(os.environ.get("LOCALAPPDATA") or (RUNTIME_DIR / "profile"))
    profile = base / "KaşifHarita" / "AppProfile"
    profile.mkdir(parents=True, exist_ok=True)
    return profile


def _start_backend(port: int) -> tuple[subprocess.Popen, object]:
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    log_handle = open(LOG_FILE, "a", encoding="utf-8")
    log_handle.write(f"\n--- KaşifHarita Desktop Launch [{time.strftime('%Y-%m-%d %H:%M:%S')}] port={port} ---\n")
    log_handle.flush()

    python_exe = _find_backend_python()
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env.setdefault("TTS_ENGINE", "auto")

    proc = subprocess.Popen(
        [
            str(python_exe),
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        cwd=str(BACKEND_DIR),
        env=env,
        stdout=log_handle,
        stderr=subprocess.STDOUT,
        creationflags=_create_no_window_flag(),
    )
    return proc, log_handle


def _stop_backend(proc: Optional[subprocess.Popen], log_handle: Optional[object]) -> None:
    if proc is not None and proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=5)
        except Exception:
            try:
                if os.name == "nt":
                    subprocess.run(
                        ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        creationflags=_create_no_window_flag(),
                        timeout=5,
                    )
                else:
                    proc.kill()
            except Exception:
                pass
    if log_handle is not None:
        try:
            log_handle.close()
        except Exception:
            pass


def _wait_until_ready(
    port: int,
    proc: Optional[subprocess.Popen],
    status_cb=None,
    timeout_s: float = 35.0,
) -> dict:
    deadline = time.monotonic() + timeout_s
    health_url = f"http://127.0.0.1:{port}/api/v1/health"
    tts_url = f"http://127.0.0.1:{port}/api/v1/ai/tts/status"

    health = None
    while time.monotonic() < deadline:
        if proc is not None and proc.poll() is not None:
            raise RuntimeError(
                f"Yerel sunucu beklenmedik şekilde kapandı (kod={proc.returncode}). Günlük: {LOG_FILE}"
            )
        health = _http_get_json(health_url, timeout=1.0)
        if health and health.get("status") == "ok":
            break
        time.sleep(0.25)

    if not health:
        raise RuntimeError(f"Yerel sunucu {int(timeout_s)} saniye içinde yanıt vermedi. Günlük: {LOG_FILE}")

    # Briefly wait (up to 8s) for local studio TTS model warmup so first click is instant
    if status_cb:
        status_cb("Türkçe stüdyo ses motoru hazırlanıyor...")
    tts_deadline = time.monotonic() + 8.0
    tts_status = {}
    while time.monotonic() < tts_deadline:
        tts_status = _http_get_json(tts_url, timeout=1.0) or {}
        if not tts_status.get("gpu_available") or tts_status.get("model_loaded"):
            break
        time.sleep(0.3)

    return {"health": health, "tts": tts_status}


def _show_error(title: str, message: str) -> None:
    try:
        import tkinter as tk
        from tkinter import messagebox

        root = tk.Tk()
        root.withdraw()
        if ICON_PATH.is_file():
            try:
                root.iconbitmap(str(ICON_PATH))
            except Exception:
                pass
        messagebox.showerror(title, message)
        root.destroy()
    except Exception:
        print(f"{title}: {message}", file=sys.stderr)


def _run_smoke_test() -> int:
    if not DIST_INDEX.is_file():
        print(json.dumps({"ok": False, "error": "frontend/dist/index.html missing"}))
        return 1
    port, already_running = _choose_port()
    proc: Optional[subprocess.Popen] = None
    log_handle: Optional[object] = None
    try:
        if not already_running:
            proc, log_handle = _start_backend(port)
        info = _wait_until_ready(port, proc)
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=3.0) as resp:
            html = resp.read().decode("utf-8", errors="ignore")
            root_status = resp.status
        browser = _find_chromium_app_browser()
        result = {
            "ok": root_status == 200 and "KaşifHarita" in html,
            "port": port,
            "already_running": already_running,
            "root_status": root_status,
            "has_title": "KaşifHarita" in html,
            "health": info["health"],
            "tts": info["tts"],
            "app_browser": str(browser) if browser else None,
            "icon_exists": ICON_PATH.is_file(),
        }
        print(json.dumps(result, ensure_ascii=False))
        return 0 if result["ok"] else 1
    finally:
        if not already_running:
            _stop_backend(proc, log_handle)


def _launch_desktop_app() -> int:
    if not DIST_INDEX.is_file():
        _show_error(
            "KaşifHarita — Kurulum Eksik",
            "Üretim arayüz dosyaları (frontend/dist) bulunamadı.\n"
            "Lütfen frontend klasöründe 'npm run build' komutunu çalıştırın.",
        )
        return 1

    import tkinter as tk
    from tkinter import ttk

    port, already_running = _choose_port()
    proc: Optional[subprocess.Popen] = None
    log_handle: Optional[object] = None
    startup_error: list[str] = []

    root = tk.Tk()
    root.title("KaşifHarita")
    root.overrideredirect(True)
    root.configure(bg="#0284C7")
    if ICON_PATH.is_file():
        try:
            root.iconbitmap(str(ICON_PATH))
        except Exception:
            pass

    w, h = 420, 210
    sw = root.winfo_screenwidth()
    sh = root.winfo_screenheight()
    root.geometry(f"{w}x{h}+{(sw - w) // 2}+{(sh - h) // 2}")
    root.attributes("-topmost", True)

    card = tk.Frame(root, bg="#FFFDF7", padx=24, pady=22)
    card.pack(fill="both", expand=True, padx=3, pady=3)

    tk.Label(
        card,
        text="🦉 KaşifHarita",
        font=("Segoe UI", 20, "bold"),
        fg="#0F172A",
        bg="#FFFDF7",
    ).pack(pady=(4, 2))

    tk.Label(
        card,
        text="Türkiye 81 İl İnteraktif Keşif ve Coğrafya Uygulaması",
        font=("Segoe UI", 9, "bold"),
        fg="#475569",
        bg="#FFFDF7",
    ).pack(pady=(0, 14))

    status_var = tk.StringVar(
        value="Yerel uygulama sunucusu başlatılıyor..."
        if not already_running
        else "KaşifHarita penceresi açılıyor..."
    )
    tk.Label(
        card,
        textvariable=status_var,
        font=("Segoe UI", 10),
        fg="#0369A1",
        bg="#FFFDF7",
    ).pack(pady=(0, 10))

    bar = ttk.Progressbar(card, mode="indeterminate", length=340)
    bar.pack(pady=(0, 6))
    bar.start(12)

    def _set_status(msg: str) -> None:
        try:
            root.after(0, lambda: status_var.set(msg))
        except Exception:
            pass

    def _boot_worker() -> None:
        nonlocal proc, log_handle
        try:
            if not already_running:
                proc, log_handle = _start_backend(port)
                _wait_until_ready(port, proc, status_cb=_set_status)
            _set_status("KaşifHarita açılıyor...")
        except Exception as exc:
            startup_error.append(str(exc))
        finally:
            try:
                root.after(150, root.quit)
            except Exception:
                pass

    thread = threading.Thread(target=_boot_worker, daemon=True)
    thread.start()
    root.mainloop()
    try:
        bar.stop()
        root.destroy()
    except Exception:
        pass

    if startup_error:
        if not already_running:
            _stop_backend(proc, log_handle)
        _show_error("KaşifHarita Başlatılamadı", startup_error[0])
        return 1

    app_url = f"http://127.0.0.1:{port}/"
    browser = _find_chromium_app_browser()

    try:
        if browser is not None:
            profile_dir = _app_profile_dir()
            browser_proc = subprocess.Popen(
                [
                    str(browser),
                    f"--app={app_url}",
                    f"--user-data-dir={profile_dir}",
                    f"--window-size={APP_WINDOW_WIDTH},{APP_WINDOW_HEIGHT}",
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--disable-features=TranslateUI",
                ],
                cwd=str(REPO_ROOT),
            )
            # Wait until the user closes the standalone KaşifHarita desktop window
            browser_proc.wait()
        else:
            webbrowser.open(app_url)
            if proc is not None:
                proc.wait()
    finally:
        if not already_running:
            _stop_backend(proc, log_handle)

    return 0


if __name__ == "__main__":
    if "--smoke-test" in sys.argv:
        sys.exit(_run_smoke_test())
    sys.exit(_launch_desktop_app())
