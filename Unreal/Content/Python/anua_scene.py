"""Build the beach inside Unreal Editor 5.9. No assets outside AnuaBuild are edited."""

from hashlib import sha256
from pathlib import Path
import unreal as ue
import anua_geometry as geo

ROOT = Path(ue.Paths.convert_relative_path_to_full(ue.Paths.project_dir()))
ML = ue.MaterialEditingLibrary
ASSETS = ue.get_editor_subsystem(ue.EditorAssetSubsystem)
ACTORS = ue.get_editor_subsystem(ue.EditorActorSubsystem)
LEVEL = ue.get_editor_subsystem(ue.LevelEditorSubsystem)
EDITOR = ue.get_editor_subsystem(ue.UnrealEditorSubsystem)
TOOLS = ue.AssetToolsHelpers.get_asset_tools()
# Positions (metres), pitch, yaw, horizontal FOV. Look along the sand toward +X.
VIEWS = {
    "beach": ((-14, -5.4, geo.ground(-14, -5.4) + 1.62), -1, 17, 85),
    "swash": ((-1, -1.9, 0.77), -12, 41, 77),
    "overhead": ((6, 0.4, 2.4), -36, 80, 65),
}


def loc(xyz):
    return ue.Vector(*(100 * c for c in xyz))


def rot(pitch, yaw):
    return ue.Rotator(roll=0, pitch=pitch, yaw=yaw)


def set_props(obj, **values):
    for key, value in values.items():
        obj.set_editor_property(key, value)
    return obj


def save(asset):
    if not ASSETS.save_loaded_asset(asset, only_if_is_dirty=False):
        raise RuntimeError(f"Cannot save {asset.get_name()}")
    return asset


def texture(folder, name):
    task = set_props(
        ue.AssetImportTask(),
        automated=True,
        replace_existing=False,
        save=True,
        filename=str(ROOT / "SourceArt" / (name + ".jpg")),
        destination_path=folder,
    )
    TOOLS.import_asset_tasks([task])
    paths = task.get_editor_property("imported_object_paths")
    if not paths:
        raise RuntimeError(f"Import failed for {name}")
    return ASSETS.load_asset(paths[0])


def shader(name):
    return (ROOT / "Shaders" / (name + ".hlsl")).read_text(encoding="utf8")


def material(folder, name):
    m = TOOLS.create_asset("M_" + name, folder, ue.Material, ue.MaterialFactoryNew())
    if not m:
        raise RuntimeError("Cannot create " + name)

    def node(cls, x, y, **props):
        obj = ML.create_material_expression(m, cls, x, y)
        if not obj:
            raise RuntimeError(f"Cannot create {cls}")
        return set_props(obj, **props)

    def constant(value, y):
        return node(ue.MaterialExpressionConstant, -310, y, r=value)

    def wire(src, dest, pin, output=""):
        if not ML.connect_material_expressions(src, output, dest, pin):
            raise RuntimeError(f"{name}: cannot connect {output} to {pin}")

    def prop(src, key, output=""):
        if not ML.connect_material_property(src, output, getattr(ue.MaterialProperty, "MP_" + key)):
            raise RuntimeError(f"{name}: cannot connect {output} to {key}")

    def custom(label, code, inputs, outputs=(), size=3, x=-760, y=0):
        def typ(n):
            return getattr(ue.CustomMaterialOutputType, "CMOT_FLOAT" + str(n))

        n = node(ue.MaterialExpressionCustom, x, y, description=label, code=code, output_type=typ(size))
        for pin in inputs:
            ML.add_custom_input(n, pin)
        for pin, width in outputs:
            ML.add_custom_output(n, pin, typ(width))
        for pin, src in inputs.items():
            wire(src, n, pin)
        return n

    if name == "Bark":
        prop(
            node(ue.MaterialExpressionTextureSample, -640, 0, texture=texture(folder, "bark")), "BASE_COLOR"
        )
        prop(constant(0.77, 300), "ROUGHNESS")
    else:
        clock = custom(
            "Seconds or fixed review time",
            "return Still < 0. ? Clock : Still;",
            {
                "Clock": node(ue.MaterialExpressionTime, -1800, 0, ignore_pause=True),
                "Still": node(
                    ue.MaterialExpressionScalarParameter,
                    -1800,
                    200,
                    parameter_name="ReviewTime",
                    default_value=-1.0,
                ),
            },
            size=1,
            x=-1370,
            y=10,
        )
        base = node(
            ue.MaterialExpressionWorldPosition,
            -1450,
            -375,
            world_position_shader_offset=ue.WorldPositionIncludedOffsets.WPT_EXCLUDE_ALL_SHADER_OFFSETS,
        )
        inputs = {"Cm": base, "Seconds": clock}
        if name == "Water":
            set_props(
                m,
                shading_model=ue.MaterialShadingModel.MSM_SINGLE_LAYER_WATER,
                blend_mode=ue.BlendMode.BLEND_OPAQUE,
                tangent_space_normal=False,
                max_world_position_offset_displacement=85.0,
                refraction_method=ue.RefractionMode.RM_INDEX_OF_REFRACTION,
            )
            prop(
                custom("Shoaling", shader("Shore") + shader("Displace"), inputs, y=-560),
                "WORLD_POSITION_OFFSET",
            )
            pixel = node(ue.MaterialExpressionWorldPosition, -1400, 460)
            out = custom(
                "Swash, capillary normals and volume",
                shader("Shore") + shader("Water"),
                {"Cm": pixel, "Seconds": clock},
                [("NormalWS", 3), ("Rough", 1), ("Cover", 1), ("Scatter", 3), ("Absorb", 3), ("Behind", 3)],
            )
            prop(out, "BASE_COLOR")
            prop(out, "NORMAL", "NormalWS")
            prop(out, "ROUGHNESS", "Rough")
            prop(out, "OPACITY", "Cover")
            prop(constant(0.255, -450), "SPECULAR")
            prop(constant(1.333, -330), "REFRACTION")
            volume = node(ue.MaterialExpressionSingleLayerWaterMaterialOutput, -155, 680)
            pins = ML.get_material_expression_input_names(volume)
            if len(pins) != 4:
                raise RuntimeError(f"Unexpected water volume inputs: {pins}")
            for pin, src, output in zip(
                pins, [out, out, constant(0.18, 915), out], ["Scatter", "Absorb", "", "Behind"]
            ):
                wire(src, volume, pin, output)
        elif name == "Sand":
            inputs["SandRGB"] = node(
                ue.MaterialExpressionTextureSample, -1380, 412, texture=texture(folder, "sand")
            )
            out = custom("Run-up and drying", shader("Shore") + shader("Sand"), inputs, [("Rough", 1)])
            prop(out, "BASE_COLOR")
            prop(out, "ROUGHNESS", "Rough")
        else:
            set_props(
                m,
                two_sided=True,
                shading_model=ue.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE,
                max_world_position_offset_displacement=4.0,
            )
            inputs["St"] = node(ue.MaterialExpressionTextureCoordinate, -1450, 400)
            prop(custom("Wind", shader("Wind"), inputs, y=-510), "WORLD_POSITION_OFFSET")
            prop(custom("Pinna", shader("Leaf"), inputs), "BASE_COLOR")
            prop(constant(0.54, 300), "ROUGHNESS")
            prop(
                node(
                    ue.MaterialExpressionConstant3Vector,
                    -440,
                    500,
                    constant=ue.LinearColor(0.11, 0.245, 0.042, 1.0),
                ),
                "SUBSURFACE_COLOR",
            )
    errors = ML.recompile_material(m)
    if errors:
        raise RuntimeError(f"{name} shader compilation failed: {list(errors)}")
    return save(m)


def spawn(cls, name, xyz, pitch=0, yaw=0):
    actor = ACTORS.spawn_actor_from_class(cls, loc(xyz), rot(pitch, yaw))
    if not actor:
        raise RuntimeError("Could not spawn " + name)
    actor.set_actor_label(name)
    return actor


def make_static_mesh(path, name, data):
    buf = ue.GeometryScriptSimpleMeshBuffers(
        vertices=[loc(p) for p in data.points],
        triangles=[ue.IntVector(*f) for f in data.faces],
        uv0=[ue.Vector2D(*v) for v in data.uv],
    )
    dm = ue.DynamicMesh()
    ue.GeometryScript_MeshEdits.append_buffers_to_mesh(dm, buf)
    if dm.get_triangle_count() != len(data.faces):
        raise RuntimeError(f"{name} lost triangles during creation")
    options = ue.GeometryScriptCreateNewStaticMeshAssetOptions(
        enable_recompute_normals=True, enable_recompute_tangents=True, enable_nanite=False
    )
    sm, outcome = ue.GeometryScript_NewAssetUtils.create_new_static_mesh_asset_from_mesh(dm, path, options)
    if not sm:
        raise RuntimeError(f"Cannot build {name}: {outcome}")
    if not sm.get_editor_property("static_materials"):
        sm.add_material(ASSETS.load_asset("/Engine/EngineMaterials/DefaultMaterial"))
    return save(sm)


def mesh(folder, name, generate, mat):
    # Shader iterations only change the material on this instance.
    path = folder + "/SM_" + name
    if ASSETS.does_asset_exist(path):
        sm = ASSETS.load_asset(path)
    else:
        sm = make_static_mesh(path, name, generate())
    actor = spawn(ue.StaticMeshActor, name, (0, 0, 0))
    comp = actor.static_mesh_component
    comp.set_static_mesh(sm)
    comp.set_material(0, mat)
    if name == "Water":
        comp.set_cast_shadow(False)
    return actor


def sky():
    spawn(ue.SkyAtmosphere, "Marine air", (0, 0, 0))
    sun = spawn(ue.DirectionalLight, "Afternoon sun", (0, 0, 13), -31, 54)
    lamp = sun.get_component_by_class(ue.DirectionalLightComponent)
    lamp.set_mobility(ue.ComponentMobility.MOVABLE)
    set_props(
        lamp, atmosphere_sun_light=True, light_source_angle=0.67, use_temperature=True, temperature=5370.0
    )
    lamp.set_intensity(65000.0)
    ambient = spawn(ue.SkyLight, "Sky bounce", (0, 0, 5)).get_component_by_class(ue.SkyLightComponent)
    ambient.set_mobility(ue.ComponentMobility.MOVABLE)
    set_props(ambient, real_time_capture=True)
    haze = spawn(ue.ExponentialHeightFog, "Sea haze", (0, 0, 0))
    set_props(
        haze.get_component_by_class(ue.ExponentialHeightFogComponent),
        fog_density=0.006,
        fog_height_falloff=0.19,
        start_distance=1800.0,
    )
    point, pitch, yaw, fov = VIEWS["beach"]
    camera = spawn(ue.CameraActor, "Strand", point, pitch, yaw)
    set_props(camera, auto_activate_for_player=ue.AutoReceiveInput.PLAYER0)
    camera.camera_component.set_field_of_view(fov)


def revision(*patterns):
    digest = sha256()
    for pattern in patterns:
        for f in sorted(ROOT.glob(pattern)):
            digest.update(f.name.encode())
            digest.update(f.read_bytes())
    return "B" + digest.hexdigest()[:12]


def build():
    """Use a new asset namespace for source changes. Never clobber a hand-edited map."""
    if (
        ue.EditorLoadingAndSavingUtils.get_dirty_map_packages()
        or ue.EditorLoadingAndSavingUtils.get_dirty_content_packages()
    ):
        raise RuntimeError("Save your edited assets and map before loading the generated beach")
    sources = ("Content/Python/anua_geometry.py", "Content/Python/anua_scene.py")
    cache = "/Game/AnuaBuild/Meshes/" + revision(*sources)
    folder = "/Game/AnuaBuild/" + revision(*sources, "Shaders/*.hlsl", "SourceArt/*.jpg")
    map_path = folder + "/Beach"
    if ASSETS.does_asset_exist(map_path):
        if not LEVEL.load_level(map_path):
            raise RuntimeError("Cannot open " + map_path)
    else:
        if ASSETS.does_directory_exist(folder):
            raise RuntimeError(
                "Incomplete previous generation in " + folder + "; preserve or move it before retrying"
            )
        ASSETS.make_directory(folder)
        if not ASSETS.does_directory_exist(cache):
            ASSETS.make_directory(cache)
        mats = {k: material(folder, k) for k in ("Water", "Sand", "Bark", "Leaf")}
        if not LEVEL.new_level(map_path):
            raise RuntimeError("Cannot create " + map_path)
        sky()
        for name in ("Sand", "Water"):
            mesh(cache, name, lambda name=name: geo.surface(name == "Water"), mats[name])
        for i, tree in enumerate(geo.PALMS, 1):
            parts = []

            def part(index, parts=parts, tree=tree):
                if not parts:
                    parts.extend(geo.palm(*tree))
                return parts[index]

            mesh(cache, "Stem" + str(i), lambda: part(0), mats["Bark"])
            mesh(cache, "Crown" + str(i), lambda: part(1), mats["Leaf"])
        if not LEVEL.save_current_level():
            raise RuntimeError("Cannot save " + map_path)
    labels = {a.get_actor_label() for a in ACTORS.get_all_level_actors()}
    missing = {"Strand", "Sand", "Water", "Crown1", "Crown2", "Stem1", "Stem2"} - labels
    if missing:
        raise RuntimeError(f"Incomplete scene: {sorted(missing)}")
    point, pitch, yaw, _ = VIEWS["beach"]
    EDITOR.set_level_viewport_camera_info(loc(point), rot(pitch, yaw))
    return map_path
