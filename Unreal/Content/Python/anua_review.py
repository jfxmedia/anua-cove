"""GPU scene captures from fixed views, independent of the desktop viewport."""

from time import strftime
from uuid import uuid4
import unreal as ue
from anua_scene import ACTORS, EDITOR, ROOT, VIEWS, loc, rot, set_props

from anua_preview import PRESETS, frame_name, playback


def render(results, mode):
    width, height, frames = PRESETS[mode]
    world = EDITOR.get_editor_world()
    if "/AnuaBuild/" not in world.get_path_name():
        raise RuntimeError("Review requires a generated beach level")
    directory = ROOT / "Saved" / "Reviews" / (strftime("%Y%m%d-%H%M%S") + "-" + uuid4().hex[:6])
    directory.mkdir(parents=True)
    actor = None
    originals = []
    try:
        for item in ACTORS.get_all_level_actors():
            if item.get_actor_label() in ("Sand", "Water", "Crown1", "Crown2"):
                comp = item.static_mesh_component
                original = comp.get_material(0)
                mid = comp.create_dynamic_material_instance(0, original)
                originals.append((comp, original, mid))
        if len(originals) != 4:
            raise RuntimeError("Missing beach materials")
        target = ue.RenderingLibrary.create_render_target2d(
            world, width, height, ue.TextureRenderTargetFormat.RTF_RGBA8
        )
        actor = ACTORS.spawn_actor_from_class(ue.SceneCapture2D, loc((0, 0, 3)), rot(0, 0), transient=True)
        cap = actor.capture_component2d
        set_props(
            cap,
            capture_every_frame=False,
            capture_on_movement=False,
            always_persist_rendering_state=True,
            texture_target=target,
            capture_source=ue.SceneCaptureSource.SCS_FINAL_COLOR_LDR,
        )
        settings = cap.get_editor_property("post_process_settings")
        set_props(
            settings,
            override_auto_exposure_min_brightness=True,
            auto_exposure_min_brightness=13.0,
            override_auto_exposure_max_brightness=True,
            auto_exposure_max_brightness=13.0,
            override_auto_exposure_bias=True,
            auto_exposure_bias=0.0,
            override_dynamic_global_illumination_method=True,
            dynamic_global_illumination_method=ue.DynamicGlobalIlluminationMethod.LUMEN,
            override_reflection_method=True,
            reflection_method=ue.ReflectionMethod.LUMEN,
        )
        set_props(cap, post_process_settings=settings, post_process_blend_weight=1.0)
        for i, (view, seconds) in enumerate(frames):
            point, pitch, yaw, fov = VIEWS[view]
            actor.set_actor_location_and_rotation(loc(point), rot(pitch, yaw), False, True)
            set_props(cap, fov_angle=fov)
            for _, _, mid in originals:
                mid.set_scalar_parameter_value("ReviewTime", seconds)
            # Let streaming, sky capture and temporal history settle between poses.
            changed_view = not i or view != frames[i - 1][0]
            for _ in range(30 if changed_view else 3):
                cap.capture_scene()
                yield
            path = directory / frame_name(i, view, seconds)
            ue.RenderingLibrary.export_render_target(world, target, str(directory), path.name)
            if not path.is_file() or path.stat().st_size < 1024:
                raise RuntimeError(f"Capture missing or empty: {path}")
            results.append(str(path))
            yield
        playback(directory, mode)
    finally:
        for comp, original, _ in originals:
            comp.set_material(0, original)
        if actor:
            ACTORS.destroy_actor(actor)
