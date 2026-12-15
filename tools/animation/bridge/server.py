"""Anua's local stdio tools. One fixed, trusted Blender file per launch."""

import json
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Annotated, Any, Literal

from mcp.server.fastmcp import FastMCP, Image
from mcp.types import ToolAnnotations
from pydantic import BaseModel, Field

source = Path(sys.argv[1]).resolve(strict=True)
blender = shutil.which("blender")
if source.suffix != ".blend" or not source.is_file() or not blender:
    raise SystemExit("Expected Blender on PATH and a trusted Traveler.blend")
worker = Path(__file__).with_name("worker.py")
takes = source.parent / (source.stem + "-takes")
server = FastMCP("Anua Blender", log_level="WARNING")
read_only = ToolAnnotations(readOnlyHint=True, openWorldHint=False)
Action = Literal["Surface", "Dive"]
Take = Annotated[str, Field(pattern="^(original|[0-9a-f]{16})$")]
Frame = Annotated[int, Field(strict=True, ge=1, le=65)]
Bone = Annotated[str, Field(pattern="^[A-Za-z0-9_.-]{1,64}$")]
Angle = Annotated[float, Field(ge=-30, le=30, allow_inf_nan=False)]


class Nudge(BaseModel):
    bone: Annotated[str, Field(pattern="^(Clavicle|Arm|Elbow|Hand|Fingers|Tips|Thigh|Knee|Foot|Toe)[LR]$")]
    frame: Frame
    degrees_xyz: tuple[Angle, Angle, Angle]
    radius: Annotated[int, Field(strict=True, ge=0, le=8)] = 0


def run(task, take, **args):
    blend = source if take == "original" else takes / (take + ".blend")
    if not blend.is_file() or blend.is_symlink() or (
        take != "original" and takes.resolve() != takes
    ):
        raise ValueError("Unknown take for this project")
    with tempfile.TemporaryDirectory() as d:
        temp = Path(d)
        request = temp / "request.json"
        request.write_text(json.dumps(dict(task=task, **args), allow_nan=False))
        result = subprocess.run(
            [blender, "--background", "--factory-startup", "--offline-mode",
             "--disable-autoexec", "--threads", "4", str(blend),
             "--python-exit-code", "1", "--python", str(worker), "--", str(request)],
            cwd=d, env={"HOME": d, "PATH": "/usr/bin:/bin", "TMPDIR": d},
            stdin=subprocess.DEVNULL, capture_output=True, timeout=45,
        )
        if result.returncode:
            raise RuntimeError((result.stderr or result.stdout).decode(errors="replace")[-800:] or
                               f"Blender exited with code {result.returncode}")
        if task == "preview":
            return Image(data=(temp / "preview.png").read_bytes(), format="png")
        data = json.loads((temp / "result.json").read_text())
        if task == "edit":
            takes.mkdir(mode=0o700, exist_ok=True)
            if takes.resolve() != takes:
                raise ValueError("Unexpected takes folder")
            take_id = secrets.token_hex(8)
            output = takes / (take_id + ".blend")
            with output.open("xb") as out, (temp / "take.blend").open("rb") as src:
                shutil.copyfileobj(src, out)
            data.update(take=take_id, file=output.name)
        return data


@server.tool(annotations=read_only)
def inspect_traveler(take: Take = "original") -> dict[str, Any]:
    """Inspect the character, available bones, action ranges and timing."""
    return run("inspect", take)


@server.tool(annotations=read_only)
def sample_stroke(action: Action,
                  frames: Annotated[list[Frame], Field(min_length=1, max_length=12)],
                  bones: Annotated[list[Bone], Field(min_length=1, max_length=12)],
                  take: Take = "original") -> dict[str, Any]:
    """Measure world joint positions in metres, XYZ right/forward/up, at selected frames."""
    return run("sample", take, action=action, frames=frames, bones=bones)


@server.tool(annotations=read_only)
def preview_stroke(action: Action, frame: Frame,
                   view: Literal["side", "rear", "top", "front"] = "side",
                   take: Take = "original") -> Image:
    """Render an orthographic pose check using Blender's CPU renderer."""
    return run("preview", take, action=action, frame=frame, view=view)


@server.tool(annotations=ToolAnnotations(readOnlyHint=False, destructiveHint=False,
                                        idempotentHint=False, openWorldHint=False))
def edit_stroke(action: Action,
                edits: Annotated[list[Nudge], Field(min_length=1, max_length=32)],
                take: Take = "original") -> dict[str, Any]:
    """Rotate local bone keys by up to 30 degrees per axis. Save a new take only.
    Set radius 1–8 for a cosine falloff on adjacent frames. Don't overlap edits
    for one bone. Frames 1 and 65 are linked. Use the returned take ID to refine.
    """
    return run("edit", take, action=action, edits=[e.model_dump() for e in edits])


if __name__ == "__main__":
    server.run(transport="stdio")
