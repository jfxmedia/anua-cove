"""Cloud authoring entry point. Run from the repository root with Python 3."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("mode", choices=["create", "bake"])
parser.add_argument("project", type=Path)
parser.add_argument("--from-game", action="store_true", help="Start with shipped limb rotations")
parser.add_argument("--out", type=Path, default=Path("public/assets/strokes.glb"))
args = parser.parse_args()
project = args.project.resolve()
if args.from_game and args.mode != "create":
    parser.error("--from-game applies to create only")
if project.suffix.lower() != ".blend":
    parser.error("Choose a .blend project path")
if args.mode == "create" and project.exists():
    parser.error("Refusing to replace existing work. Choose a new project name.")
if args.mode == "bake" and (not project.is_file() or args.out.suffix != ".glb"):
    parser.error("Supply an existing .blend project and a .glb output")
if args.out.resolve() == Path("public/assets/traveler.glb").resolve():
    parser.error("The original skinned mesh is never a clip export target")

with tempfile.TemporaryDirectory(prefix="cove-") as work:
    ref = Path(work, "reference.json")
    cmd = ["blender", "--background", "--factory-startup", "--disable-autoexec", "--offline-mode", "-t", "4"]
    if args.mode == "create":
        project.parent.mkdir(parents=True, exist_ok=True)
        with ref.open("wb") as output:
            capture = ["node", "tools/animation/reference.mjs"]
            if args.from_game:
                capture.append("--from-game")
            subprocess.run(capture, stdout=output, check=True)
    else:
        cmd.append(str(project))
    subprocess.run(cmd + ["--python-exit-code", "1", "--python", "tools/animation/actions.py",
                          "--", args.mode, str(project), str(ref), str(args.out.resolve())],
                   env={**os.environ, "BLENDER_USER_CONFIG": work}, check=True)
