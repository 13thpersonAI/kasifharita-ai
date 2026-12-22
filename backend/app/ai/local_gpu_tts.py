"""Local CUDA GPU Studio Turkish TTS Engine (Chatterbox Multilingual + Disk Cache).

Runs 100% offline with ZERO API keys on local NVIDIA GPUs (e.g., RTX 5060 Blackwell),
while gracefully disabling itself on CPU-only environments so the backend transparently
falls back to edge-tts.
"""

from __future__ import annotations

import hashlib
import io
import logging
import re
import threading
import time
from pathlib import Path
from typing import Any, Literal, Optional

logger = logging.getLogger("kasifharita")

VOICE_REFS_DIR = Path(__file__).resolve().parent / "voice_refs"

_TR_ONES = ("", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz")
_TR_TENS = ("", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan")
_PLATE_OR_NUM_RE = re.compile(r"\b(\d{1,4})\b")


def _int_to_turkish(n: int) -> str:
    if n == 0:
        return "sıfır"
    if n < 0 or n > 9999:
        return str(n)
    parts: list[str] = []
    thousands = n // 1000
    if thousands == 1:
        parts.append("bin")
    elif thousands > 1:
        parts.append(f"{_TR_ONES[thousands]} bin")
    rem = n % 1000
    hundreds = rem // 100
    if hundreds == 1:
        parts.append("yüz")
    elif hundreds > 1:
        parts.append(f"{_TR_ONES[hundreds]} yüz")
    rem %= 100
    tens = rem // 10
    ones = rem % 10
    if tens:
        parts.append(_TR_TENS[tens])
    if ones:
        parts.append(_TR_ONES[ones])
    return " ".join(parts)


def _expand_turkish_numbers(text: str) -> str:
    """Convert numeric tokens (like '01', '34', '1923') into natural Turkish words."""

    def _repl(match: re.Match[str]) -> str:
        raw = match.group(1)
        if len(raw) == 2 and raw.startswith("0") and raw != "00":
            return f"sıfır {_TR_ONES[int(raw[1])]}"
        val = int(raw)
        if val <= 9999:
            return _int_to_turkish(val)
        return raw

    return _PLATE_OR_NUM_RE.sub(_repl, text)


class LocalGpuTtsEngine:
    """Thread-safe Chatterbox Multilingual Turkish TTS engine with persistent disk cache."""

    def __init__(
        self,
        *,
        mode: Literal["auto", "gpu", "edge"] = "auto",
        cache_dir: Optional[Path] = None,
        max_disk_cache_mb: int = 500,
    ) -> None:
        self._mode = mode
        self._cache_dir = cache_dir
        self._max_disk_cache_bytes = max(32, max_disk_cache_mb) * 1024 * 1024

        self._load_lock = threading.Lock()
        self._infer_lock = threading.Lock()
        self._model: Any = None
        self._sr: int = 24000
        self._conds_by_voice: dict[str, Any] = {}
        self._load_failed: bool = False
        self._available: bool = self._detect_availability()

        if self._available and self._cache_dir is not None:
            try:
                self._cache_dir.mkdir(parents=True, exist_ok=True)
            except Exception as exc:
                logger.warning("local_gpu_tts_cache_dir_failed: %r", exc)

    def _detect_availability(self) -> bool:
        if self._mode == "edge":
            return False
        try:
            import torch

            if not torch.cuda.is_available():
                return False
            import chatterbox.mtl_tts  # noqa: F401
            import soundfile  # noqa: F401
            return True
        except Exception:
            return False

    def is_available(self) -> bool:
        return self._available and not self._load_failed

    def is_loaded(self) -> bool:
        return self._model is not None

    def _voice_ref_path(self, voice_key: str) -> Optional[Path]:
        norm = "emel" if voice_key in ("emel", "defne") else "ahmet"
        candidate = VOICE_REFS_DIR / f"{norm}_ref.wav"
        return candidate if candidate.exists() else None

    def _disk_cache_path(self, text: str, voice_key: str) -> Optional[Path]:
        if self._cache_dir is None:
            return None
        norm_voice = "emel" if voice_key in ("emel", "defne") else "ahmet"
        digest = hashlib.sha256(f"cb_v1|{norm_voice}|{text}".encode("utf-8")).hexdigest()[:24]
        return self._cache_dir / f"cb_{norm_voice}_{digest}.wav"

    def get_cached_wav(self, text: str, voice_key: str) -> Optional[bytes]:
        path = self._disk_cache_path(text, voice_key)
        if path is not None and path.exists():
            try:
                data = path.read_bytes()
                if len(data) > 512:
                    path.touch()
                    return data
            except Exception:
                return None
        return None

    def _write_disk_cache(self, text: str, voice_key: str, wav_bytes: bytes) -> None:
        path = self._disk_cache_path(text, voice_key)
        if path is None or self._cache_dir is None:
            return
        try:
            tmp_path = path.with_suffix(".tmp")
            tmp_path.write_bytes(wav_bytes)
            tmp_path.replace(path)
            self._prune_disk_cache_if_needed()
        except Exception as exc:
            logger.warning("local_gpu_tts_disk_write_failed: %r", exc)

    def _prune_disk_cache_if_needed(self) -> None:
        if self._cache_dir is None:
            return
        try:
            files = sorted(
                self._cache_dir.glob("cb_*.wav"),
                key=lambda p: p.stat().st_mtime,
            )
            total = sum(f.stat().st_size for f in files)
            while total > self._max_disk_cache_bytes and len(files) > 10:
                oldest = files.pop(0)
                sz = oldest.stat().st_size
                oldest.unlink(missing_ok=True)
                total -= sz
        except Exception:
            pass

    def ensure_loaded(self) -> bool:
        if not self.is_available():
            return False
        if self._model is not None:
            return True

        with self._load_lock:
            if self._model is not None:
                return True
            if self._load_failed:
                return False
            t0 = time.perf_counter()
            try:
                import torch
                from chatterbox.mtl_tts import ChatterboxMultilingualTTS

                logger.info("local_gpu_tts_loading device=cuda")
                model = ChatterboxMultilingualTTS.from_pretrained(device="cuda")
                self._sr = int(model.sr)

                # Precompute speaker conditionals once for instant voice switching
                for voice_key in ("ahmet", "emel"):
                    ref_path = self._voice_ref_path(voice_key)
                    if ref_path is not None:
                        model.prepare_conditionals(str(ref_path), exaggeration=0.58)
                        self._conds_by_voice[voice_key] = model.conds

                self._model = model
                vram_gb = torch.cuda.memory_allocated() / 1e9
                logger.info(
                    "local_gpu_tts_ready elapsed_s=%.2f vram_gb=%.2f voices=%s",
                    time.perf_counter() - t0,
                    vram_gb,
                    list(self._conds_by_voice.keys()),
                )
                return True
            except Exception as exc:
                self._load_failed = True
                logger.warning("local_gpu_tts_load_failed: %r", exc)
                return False

    def warmup_async(self) -> None:
        if not self.is_available():
            return
        thread = threading.Thread(
            target=self.ensure_loaded,
            name="chatterbox-gpu-warmup",
            daemon=True,
        )
        thread.start()

    def _master_audio(self, wav_np: Any) -> bytes:
        """Trim trailing breath/silence, apply smooth micro-fades, peak-normalize, encode WAV."""
        import librosa
        import numpy as np
        import soundfile as sf

        audio = np.asarray(wav_np, dtype=np.float32).squeeze()
        if audio.ndim > 1:
            audio = audio[0]

        # Trim leading/trailing silence and trailing breath artifacts cleanly
        trimmed, _ = librosa.effects.trim(audio, top_db=30, frame_length=1024, hop_length=256)
        if trimmed.size > int(self._sr * 0.2):
            audio = trimmed

        # Smooth 20ms fade-in & 35ms fade-out to eliminate click/breath tails
        fade_in = min(int(self._sr * 0.02), audio.size // 4)
        fade_out = min(int(self._sr * 0.035), audio.size // 4)
        if fade_in > 1:
            audio[:fade_in] *= np.linspace(0.0, 1.0, fade_in, dtype=np.float32)
        if fade_out > 1:
            audio[-fade_out:] *= np.linspace(1.0, 0.0, fade_out, dtype=np.float32)

        # Peak normalize to -1 dBFS (0.89) for crisp, consistent classroom playback
        peak = float(np.max(np.abs(audio))) if audio.size > 0 else 0.0
        if peak > 1e-5:
            audio = (audio / peak) * 0.89

        # Add 80ms clean silence pad at end so chained chunks breathe naturally
        pad = np.zeros(int(self._sr * 0.08), dtype=np.float32)
        audio = np.concatenate([audio, pad])

        buf = io.BytesIO()
        sf.write(buf, audio, self._sr, format="WAV", subtype="PCM_16")
        return buf.getvalue()

    def synthesize_wav(self, text: str, voice_key: str) -> tuple[bytes, bool]:
        """Synthesize studio Turkish WAV on local CUDA GPU; returns (wav_bytes, cache_hit)."""
        norm_voice = "emel" if voice_key in ("emel", "defne") else "ahmet"
        spoken_text = _expand_turkish_numbers(text)

        cached = self.get_cached_wav(spoken_text, norm_voice)
        if cached is not None:
            return cached, True

        if not self.ensure_loaded() or self._model is None:
            raise RuntimeError("Local GPU TTS model is unavailable.")

        import torch

        with self._infer_lock:
            # Re-check cache inside lock in case another worker just wrote it
            cached_again = self.get_cached_wav(spoken_text, norm_voice)
            if cached_again is not None:
                return cached_again, True

            conds = self._conds_by_voice.get(norm_voice)
            if conds is not None:
                self._model.conds = conds

            with torch.inference_mode():
                wav = self._model.generate(
                    spoken_text,
                    language_id="tr",
                    exaggeration=0.58,
                    cfg_weight=0.45,
                    temperature=0.72,
                    repetition_penalty=2.0,
                )
            wav_np = wav.squeeze().detach().cpu().numpy()

        wav_bytes = self._master_audio(wav_np)
        self._write_disk_cache(spoken_text, norm_voice, wav_bytes)
        return wav_bytes, False
