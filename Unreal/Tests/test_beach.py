"""Offline contract tests. A real editor run and visual review are still required."""

from contextlib import redirect_stdout
from email.message import Message
from io import BytesIO, StringIO
import importlib.util
import json
from math import isfinite
from pathlib import Path
from random import Random
import struct
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import MagicMock, patch
import zlib

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import host  # noqa: E402
import anua_geometry as geo  # noqa: E402
import anua_preview as preview  # noqa: E402


class GeometryTests(unittest.TestCase):
    def check_mesh(self, mesh):
        self.assertEqual(len(mesh.points), len(mesh.uv))
        self.assertTrue(all(isfinite(x) for p in mesh.points for x in p))
        self.assertTrue(all(isfinite(x) for p in mesh.uv for x in p))
        self.assertTrue(all(0 <= i < len(mesh.points) for face in mesh.faces for i in face))
        self.assertEqual(len(mesh.faces), len(set(mesh.faces)))

    def test_surfaces(self):
        for ocean in [False, True]:
            mesh = geo.surface(ocean)
            self.check_mesh(mesh)
            self.assertGreater(len(mesh.faces), 200000)
            self.assertLess(len(mesh.faces), 500000)
            for ia, ib, ic in mesh.faces:
                a, b, c = mesh.points[ia], mesh.points[ib], mesh.points[ic]
                # Front side faces the sky under the UE winding convention.
                self.assertLess((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]), 0.0)
            if ocean:
                self.assertTrue(all(z == 0 for x, y, z in mesh.points))
                self.assertGreater(max(y for x, y, z in mesh.points), 2500)
                self.assertLess(min(y for x, y, z in mesh.points), -4)
            else:
                self.assertEqual(next(z for x, y, z in mesh.points if x == y == 0), geo.ground(0, 0))

    def test_bed_crosses_the_swash_band(self):
        for i in range(-100, 101):
            x = i / 4
            shore = geo.strand(x)
            self.assertLess(abs(geo.ground(x, shore)), 0.013)
            self.assertGreater(geo.ground(x, shore - 2), 0.15)
            self.assertLess(geo.ground(x, shore + 2), -0.15)

    def test_two_grounded_repeatable_palms(self):
        self.assertEqual(len(geo.PALMS), 2)
        for tree in geo.PALMS:
            x, y, height, _, _ = tree
            self.assertGreater(geo.ground(x, y), 0.3)
            stem, crown = geo.palm(*tree)
            for mesh in [stem, crown]:
                self.check_mesh(mesh)
            self.assertLess(stem.points[0][2], geo.ground(x, y))
            self.assertGreater(max(p[2] for p in crown.points), height)
            self.assertEqual(crown.points, geo.palm(*tree)[1].points)


class LauncherTests(unittest.TestCase):
    def test_engine_and_config(self):
        with TemporaryDirectory() as tmp, patch.object(host, "ROOT", Path(tmp)):
            build = Path(tmp) / "Engine/Build/Build.version"
            build.parent.mkdir(parents=True)
            exe = Path(tmp) / "Engine/Binaries/Win64/UnrealEditor.exe"
            exe.parent.mkdir(parents=True)
            exe.touch()
            build.write_text('{"MajorVersion":5,"MinorVersion":8}')
            with self.assertRaises(ValueError):
                host.editor_path(Path(tmp))
            build.write_text('{"MajorVersion":5,"MinorVersion":9}')
            self.assertEqual(exe, host.editor_path(Path(tmp)))
            host.configure()
            conf = Path(tmp) / ".codex/config.toml"
            self.assertIn("http://127.0.0.1:18759/mcp", conf.read_text())
            conf.write_text("# existing configuration")
            with redirect_stdout(StringIO()):
                host.configure()
            self.assertEqual(conf.read_text(), "# existing configuration")

    def test_project(self):
        project = json.loads((ROOT / "AnuaCove.uproject").read_text())
        self.assertEqual(project["EngineAssociation"], "5.9")
        plugins = {p["Name"] for p in project["Plugins"] if p["Enabled"]}
        self.assertTrue(
            {
                "GeometryScripting",
                "PythonScriptPlugin",
                "ModelContextProtocol",
                "ToolsetRegistry",
                "EditorToolset",
            }
            <= plugins
        )
        for path in ROOT.rglob("*.py"):
            compile(path.read_text(encoding="utf8"), str(path), "exec")

    def simulate(self, pid, tools):
        calls = []

        def respond(request, timeout):
            self.assertEqual(request.full_url, "http://127.0.0.1:18759/mcp")
            body = json.loads(request.data)
            method = body["method"]
            calls.append(method)
            if method == "initialize":
                result = {
                    "serverInfo": {"name": "unreal-mcp"},
                    "protocolVersion": "2025-06-18",
                    "_meta": {
                        "com.epicgames.unrealengine/instance": {"processId": pid, "projectName": "AnuaCove"}
                    },
                }
            else:
                self.assertEqual(request.get_header("Mcp-session-id"), "test-session")
                result = {}
            if method == "tools/list":
                result = {"tools": [{"name": "list_toolsets"}]}
            if method == "tools/call":
                self.assertEqual(body["params"], {"name": "list_toolsets", "arguments": {}})
                result = {"content": [{"type": "text", "text": tools}]}
            raw = json.dumps({"jsonrpc": "2.0", "id": body.get("id"), "result": result}).encode()
            stream = method == "tools/call"
            response = BytesIO(b"data: " + raw + b"\n\n" if stream else raw)
            response.headers = Message()
            response.headers["Content-Type"] = "text/event-stream" if stream else "application/json"
            response.headers["Mcp-Session-Id"] = "test-session"
            return response

        with patch("urllib.request.OpenerDirector.open", side_effect=respond), redirect_stdout(StringIO()):
            host.check_mcp(91)
        self.assertEqual(calls, ["initialize", "notifications/initialized", "tools/list", "tools/call"])

    def test_mcp_handshake_and_search(self):
        self.simulate(91, "anua_tools.AnuaBeachTools")

    def test_no_wrong_process_or_missing_tools(self):
        with self.assertRaisesRegex(RuntimeError, "process ID"):
            self.simulate(92, "AnuaBeachTools")
        with self.assertRaisesRegex(RuntimeError, "missing"):
            self.simulate(91, "OtherToolset")


class SessionTests(unittest.TestCase):
    def test_stop_only_targets_clean_idle_offscreen_session(self):
        with TemporaryDirectory() as tmp:
            fake = MagicMock()
            fake.Paths.convert_relative_path_to_full.return_value = tmp
            fake.SystemLibrary.get_engine_version.return_value = "5.9"
            packages = fake.EditorLoadingAndSavingUtils
            packages.get_dirty_map_packages.return_value = []
            packages.get_dirty_content_packages.return_value = []
            spec = importlib.util.spec_from_file_location("anua_host", ROOT / "Content/Python/anua_host.py")
            worker = importlib.util.module_from_spec(spec)
            with patch.dict(sys.modules, {"unreal": fake}):
                spec.loader.exec_module(worker)
            with (
                patch.object(host, "ROOT", Path(tmp)),
                patch.object(host, "STATUS", worker.STATUS),
                patch.object(host.time, "sleep", side_effect=lambda _: worker.watch_for_stop(1.1)),
                redirect_stdout(StringIO()),
            ):
                worker.update("ready")
                with self.assertRaisesRegex(RuntimeError, "No idle"):
                    host.request_stop()
                worker.update("building", offscreen=True)
                with self.assertRaisesRegex(RuntimeError, "No idle"):
                    host.request_stop()
                worker.update("ready")
                packages.get_dirty_map_packages.return_value = ["Unsaved"]
                with self.assertRaisesRegex(RuntimeError, "unsaved"):
                    host.request_stop()
                fake.SystemLibrary.quit_editor.assert_not_called()
                packages.get_dirty_map_packages.return_value = []
                host.request_stop()
                self.assertEqual(host.status()["phase"], "stopping")
                fake.SystemLibrary.quit_editor.assert_called_once_with()

    def test_launcher_arguments(self):
        with (
            patch.object(host, "editor_path", return_value="UnrealEditor.exe"),
            patch.object(host, "configure"),
            patch.object(host.socket, "socket") as sock,
            patch.object(host.subprocess, "Popen") as popen,
            patch.object(host.subprocess, "CREATE_NEW_PROCESS_GROUP", 512, create=True),
            patch.object(host, "verify") as verify,
            patch.object(host, "status", return_value={"pid": 101, "phase": "ready"}),
            patch.object(sys, "argv", ["host.py", "UE_5.9", "start"]),
            redirect_stdout(StringIO()),
        ):
            proc = popen.return_value
            proc.pid = 101
            proc.poll.return_value = None
            sock.return_value.__enter__.return_value.connect_ex.return_value = 0
            with self.assertRaisesRegex(RuntimeError, "Port in use"):
                host.main()
            popen.assert_not_called()
            sock.return_value.__enter__.return_value.connect_ex.return_value = 1
            host.main()
            args = popen.call_args.args[0]
            self.assertTrue(
                {
                    "-d3d12",
                    "-RenderOffScreen",
                    "-Unattended",
                    "-AnuaHost",
                    "-ModelContextProtocolStartServer",
                    "-ModelContextProtocolPort=18759",
                }
                <= set(args)
            )
            self.assertFalse(any("nullrhi" in s.lower() for s in args))
            verify.assert_called_once()


class ReviewTests(unittest.TestCase):
    def test_sampling_and_player(self):
        for name, count in [("quick", 1), ("detail", 3), ("waves", 12), ("motion", 48)]:
            width, height, frames = preview.PRESETS[name]
            self.assertEqual(len(frames), count)
            self.assertEqual(width * 9, height * 16)
            with TemporaryDirectory() as tmp:
                preview.playback(Path(tmp), name)
                page = Path(tmp) / "playback.html"
                self.assertEqual(page.exists(), count > 3)
                if count > 3:
                    html = page.read_text(encoding="utf8")
                    self.assertIn(f"const count = {count}, step = {4800 // count}", html)
                    self.assertIn(preview.frame_name(0, *frames[0]), html)
                    self.assertEqual(
                        [round(t * 1000) for view, t in frames], list(range(0, 4800, 4800 // count))
                    )

    def test_reject_blank_corrupt_or_repeated_frames(self):
        def chunk(key, data):
            return struct.pack(">I", len(data)) + key + data + struct.pack(">I", zlib.crc32(key + data))

        def png(raw):
            return (
                b"\x89PNG\r\n\x1a\n"
                + chunk(b"IHDR", struct.pack(">IIBBBBB", 768, 432, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw))
                + chunk(b"IEND", b"")
            )

        with (
            TemporaryDirectory() as tmp,
            patch.object(host, "ROOT", Path(tmp)),
            patch.object(host, "check_mcp"),
            redirect_stdout(StringIO()),
        ):
            folder = Path(tmp) / "Saved/Reviews/test"
            folder.mkdir(parents=True)
            frames = preview.PRESETS["waves"][2]
            images = [folder / preview.frame_name(i, *f) for i, f in enumerate(frames)]
            img = images[0]
            img.write_bytes(png(bytes(432 * (768 * 3 + 1))))
            with self.assertRaisesRegex(ValueError, "blank"):
                host.verify_frame(img, (768, 432))
            rng = Random(0)
            image = png(b"".join(b"\0" + rng.randbytes(768 * 3) for i in range(432)))
            img.write_bytes(image[:-1] + bytes([image[-1] ^ 1]))
            with self.assertRaisesRegex(ValueError, "checksum"):
                host.verify_frame(img, (768, 432))
            img.write_bytes(image)
            images[1].write_bytes(image)
            state = dict(
                phase="ready",
                pid=91,
                tools_registered=True,
                project=tmp,
                engine="5.9",
                level="/Game/AnuaBuild/test/Beach",
                mode="waves",
                images=images,
            )
            with self.assertRaisesRegex(RuntimeError, "Repeated frames"):
                host.verify(state)
