"""Single-flight editor jobs. MCP calls return immediately, including during warm-up."""

import importlib
import json
import os
from pathlib import Path
import traceback
from uuid import uuid4
import unreal as ue
from anua_preview import PRESETS

ROOT = Path(ue.Paths.convert_relative_path_to_full(ue.Paths.project_dir()))
STATUS = ROOT / "Saved" / "BeachStatus.json"
state = dict(
    pid=os.getpid(),
    engine=ue.SystemLibrary.get_engine_version(),
    project=str(ROOT),
    phase="idle",
    level=None,
    images=[],
    session=uuid4().hex,
    offscreen=False,
)
_handle = None
_job = None


def update(phase, **info):
    state.update(phase=phase, **info)
    STATUS.parent.mkdir(parents=True, exist_ok=True)
    temp = STATUS.with_suffix(".tmp")
    temp.write_text(json.dumps(state, indent=2), encoding="utf8")
    temp.replace(STATUS)
    ue.log("Anua: " + phase)


def run_job(rebuild, review):
    # init_unreal runs early. Defer world access until the editor has ticked.
    for _ in range(10):
        yield
    registry = ue.AssetRegistryHelpers.get_asset_registry()
    while registry.is_loading_assets():
        yield
    if rebuild:
        update("building")
        import anua_geometry
        import anua_scene

        importlib.reload(anua_geometry)
        importlib.reload(anua_scene)
        state["level"] = anua_scene.build()
        yield
    if review:
        import anua_review

        importlib.reload(anua_review)
        update("rendering")
        yield from anua_review.render(state["images"], review)
    update("ready")


def tick(delta):
    global _job, _handle
    try:
        next(_job)
        return
    except StopIteration:
        pass
    except Exception:
        message = traceback.format_exc()
        ue.log_error(message)
        update("failed", error=message)
    ue.unregister_slate_post_tick_callback(_handle)
    _handle = _job = None


def queue(rebuild, review):
    global _job, _handle
    if _job is not None:
        raise RuntimeError("A beach job is already running")
    if review is not None and review not in PRESETS:
        raise ValueError("Use quick, waves, motion or detail")
    update("queued", images=[], error=None, mode=review)
    _job = run_job(rebuild, review)
    _handle = ue.register_slate_post_tick_callback(tick)
    return json.dumps(state)


# Stop only this launcher's offscreen editor, even if MCP registration failed.
_shutdown_timer = 0.0


def watch_for_stop(delta):
    global _shutdown_timer
    _shutdown_timer += delta
    if _shutdown_timer < 1.0:
        return
    _shutdown_timer = 0.0
    request = STATUS.with_name("Stop-" + state["session"])
    if not request.is_file():
        return
    request.unlink()
    packages = ue.EditorLoadingAndSavingUtils
    if _job is not None or packages.get_dirty_map_packages() or packages.get_dirty_content_packages():
        update(state["phase"], stop_error="Editor is busy or has unsaved changes. Leaving it running.")
        return
    update("stopping")
    ue.SystemLibrary.quit_editor()
