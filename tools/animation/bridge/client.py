"""Run the Blender MCP tools locally.

python3 -I client.py TRAVELER.blend|CODEX_HOME check [NEW-PNG]
python3 -I client.py TRAVELER.blend|CODEX_HOME inspect_traveler
python3 -I client.py TRAVELER.blend|CODEX_HOME sample_stroke '{"action":"Dive","frames":[33],"bones":["KneeR"]}'
python3 -I client.py TRAVELER.blend|CODEX_HOME preview_stroke '{"action":"Surface","frame":33,"view":"side"}' NEW-PNG
python3 -I client.py TRAVELER.blend|CODEX_HOME edit_stroke '{"action":"Surface","edits":[{"bone":"KneeR","frame":33,"degrees_xyz":[3,0,0],"radius":4}]}'

Views include side, front, rear and top. Use "take":"<id>" to work on a previous edit.
"""

import asyncio
import base64
import json
import sys
import tomllib
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def main():
    if "-h" in sys.argv or "--help" in sys.argv:
        print(__doc__)
        return
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    target = Path(sys.argv[1]).resolve(strict=True)
    if target.suffix == ".blend":
        server = Path(__file__).with_name("server.py")
        launch = StdioServerParameters(command=sys.executable, args=["-I", str(server), str(target)])
    else:
        config = tomllib.loads((target / "config.toml").read_text())
        entry = config["mcp_servers"]["anua-blender"]
        launch = StdioServerParameters(command=entry["command"], args=entry["args"])
    source = Path(launch.args[-1]).resolve(strict=True)
    async with stdio_client(launch) as io, ClientSession(*io) as client:
        hello = await client.initialize()
        tools = [t.name for t in (await client.list_tools()).tools]
        print(hello.serverInfo.name, hello.protocolVersion, tools, file=sys.stderr)
        assert set(tools) == {"inspect_traveler", "sample_stroke", "preview_stroke", "edit_stroke"}

        async def call(name, **args):
            result = await client.call_tool(name, args)
            if result.isError:
                raise RuntimeError(result.content[0].text)
            return result

        if sys.argv[2] != "check":
            name = sys.argv[2]
            if name not in tools or (name == "preview_stroke" and len(sys.argv) != 5):
                raise SystemExit("Choose an available tool. Preview requires an output PNG.")
            args = json.loads(sys.argv[3]) if len(sys.argv) >= 4 else {}
            result = await call(name, **args)
            if name == "preview_stroke":
                with Path(sys.argv[4]).open("xb") as f:
                    f.write(base64.b64decode(result.content[0].data))
            else:
                print(json.dumps(result.structuredContent))
            return

        metadata = (await call("inspect_traveler")).structuredContent
        print(metadata)
        sample = dict(frames=[1, 2, 33, 64, 65], bones=["KneeR", "FootR"])
        above = (await call("sample_stroke", action="Surface", **sample)).structuredContent
        below = (await call("sample_stroke", action="Dive", **sample)).structuredContent
        print("Surface/Dive knee Z at frame 33", above["positions"]["33"]["KneeR"][2],
              below["positions"]["33"]["KneeR"][2])
        assert above["positions"]["1"]["KneeR"][2] > below["positions"]["1"]["KneeR"][2]
        bad = await client.call_tool("preview_stroke", dict(action="Dive", frame=66))
        assert bad.isError
        edit = dict(bone="KneeR", frame=1, degrees_xyz=[6, 0, 0], radius=1)
        forbidden = dict(action="Dive", edits=[dict(edit, bone="Hips")])
        assert (await client.call_tool("edit_stroke", forbidden)).isError
        new = (await call("edit_stroke", action="Surface", edits=[edit])).structuredContent
        try:
            assert new["keys"] == 4
            tuned = (await call("sample_stroke", action="Surface", take=new["take"],
                                **sample)).structuredContent
            for f in ["1", "2", "64", "65"]:
                assert tuned["positions"][f]["FootR"] != above["positions"][f]["FootR"]
            assert tuned["positions"]["1"] == tuned["positions"]["65"]
            assert tuned["positions"]["33"] == above["positions"]["33"]
            assert (await call("sample_stroke", action="Surface", **sample)).structuredContent == above
        finally:
            (source.parent / (source.stem + "-takes") / (new["take"] + ".blend")).unlink()
        render = await call("preview_stroke", action="Surface", frame=33)
        image = base64.b64decode(render.content[0].data)
        assert image.startswith(b"\x89PNG")
        if len(sys.argv) == 4:
            with Path(sys.argv[3]).open("xb") as f:
                f.write(image)
        print("MCP OK", len(image), "PNG bytes")


asyncio.run(main())
