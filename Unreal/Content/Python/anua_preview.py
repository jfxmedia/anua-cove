"""Shared by the editor and the standalone verifier. No Unreal imports."""

from pathlib import Path

# Width, height and (camera name, shader seconds).
PRESETS = {
    "quick": (960, 540, [("beach", 0.0)]),
    "waves": (768, 432, [("swash", i * 0.4) for i in range(12)]),
    "motion": (768, 432, [("swash", i * 0.1) for i in range(48)]),
    "detail": (1920, 1080, [("beach", 0.0), ("swash", 4.4), ("overhead", 4.4)]),
}


def frame_name(index, view, seconds):
    return f"{index:02d}-{view}-{seconds:.1f}.png"


def playback(directory, mode):
    """Self-contained local player referencing only the sibling PNGs."""
    if mode not in ("waves", "motion"):
        return
    source = Path(__file__).with_name("playback.html").read_text(encoding="utf8")
    frames = PRESETS[mode][2]
    page = source.replace("__COUNT__", str(len(frames))).replace("__MS__", str(round(1000 * frames[1][1])))
    (directory / "playback.html").write_text(page, encoding="utf8")
