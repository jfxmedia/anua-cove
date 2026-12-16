"""Start the local G16 editor and verify the native MCP endpoint and rendered frames."""

import argparse
import json
import re
from pathlib import Path
import socket
import struct
import subprocess
import sys
import time
import urllib.request
import zlib

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "Content" / "Python"))
from anua_preview import PRESETS, frame_name  # noqa: E402

PORT = 18759
URL = f"http://127.0.0.1:{PORT}/mcp"
STATUS = ROOT / "Saved" / "BeachStatus.json"


def editor_path(engine):
    info = json.loads((engine / "Engine/Build/Build.version").read_text(encoding="utf-8-sig"))
    if (info["MajorVersion"], info["MinorVersion"]) != (5, 9):
        raise ValueError("Set UE_5_9_ROOT to a 5.9 installation")
    exe = engine / "Engine/Binaries/Win64/UnrealEditor.exe"
    if not exe.is_file():
        raise FileNotFoundError(exe)
    return exe


def configure():
    # Codex project settings only. Don't overwrite existing user configuration.
    config = ROOT / ".codex" / "config.toml"
    config.parent.mkdir(exist_ok=True)
    if config.exists():
        if URL not in config.read_text(encoding="utf-8-sig"):
            print(f'Preserved {config}. Add [mcp_servers.anua] with url = "{URL}" there.')
        return
    with config.open("x", encoding="utf8") as fp:
        fp.write(f'[mcp_servers.anua]\nurl = "{URL}"\nstartup_timeout_sec = 40\ntool_timeout_sec = 300\n')


def check_mcp(pid):
    # No system proxy, redirects or remote access for editor RPC.
    class LocalOnly(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            raise RuntimeError("MCP must not redirect")

    client = urllib.request.build_opener(urllib.request.ProxyHandler({}), LocalOnly())
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}

    def rpc(method, params, msgid=None):
        body = dict(jsonrpc="2.0", method=method, params=params)
        if msgid is not None:
            body["id"] = msgid
        req = urllib.request.Request(URL, json.dumps(body).encode(), headers)
        with client.open(req, timeout=25) as res:
            if res.headers.get("Mcp-Session-Id"):
                headers["Mcp-Session-Id"] = res.headers["Mcp-Session-Id"]
            if msgid is None:
                return
            if res.headers.get_content_type() == "text/event-stream":
                msg = next(
                    v
                    for v in (json.loads(line[5:]) for line in res if line.startswith(b"data:"))
                    if v.get("id") == msgid
                )
            else:
                msg = json.load(res)
        if "error" in msg or msg.get("id") != msgid or msg["result"].get("isError"):
            raise RuntimeError(f"{method} failed: {str(msg)[:350]}")
        return msg["result"]

    hello = rpc(
        "initialize",
        dict(
            protocolVersion="2025-06-18", capabilities={}, clientInfo=dict(name="anua-check", version="1.0")
        ),
        1,
    )
    if hello["serverInfo"]["name"] != "unreal-mcp":
        raise RuntimeError("Another server is using the Unreal port")
    instance = hello.get("_meta", {}).get("com.epicgames.unrealengine/instance", {})
    identity = {k.lower().replace("_", ""): v for k, v in instance.items()}
    if str(identity.get("processid", identity.get("pid", ""))) != str(pid):
        raise RuntimeError("MCP process ID does not match this editor. Check the project and port.")
    if "projectname" in identity and identity["projectname"] != "AnuaCove":
        raise RuntimeError("MCP is serving a different project")
    headers["MCP-Protocol-Version"] = hello["protocolVersion"]
    rpc("notifications/initialized", {})
    listing = rpc("tools/list", {}, 2)
    if any(tool["name"] == "list_toolsets" for tool in listing["tools"]):
        listing = rpc("tools/call", dict(name="list_toolsets", arguments={}), 3)
    if "anuabeachtools" not in json.dumps(listing).lower().replace(" ", "").replace("_", ""):
        raise RuntimeError("AnuaBeachTools missing. Check the log and refresh Unreal MCP tools.")
    print(f"Unreal MCP verified on loopback, PID {pid}, project toolset available.")


def verify_frame(path, dimensions):
    # Verify a complete 8-bit UE PNG including chunk CRCs. Always inspect the image too.
    data = path.read_bytes()
    if len(data) < 45 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Invalid preview: {path}")
    width, height = struct.unpack_from(">II", data, 16)
    if (width, height) != dimensions or data[12:16] != b"IHDR":
        raise ValueError("Unexpected dimensions")
    i = 8
    compressed = bytearray()
    while i < len(data):
        size = struct.unpack_from(">I", data, i)[0]
        kind = data[i + 4 : i + 8]
        end = i + 8 + size
        if zlib.crc32(data[i + 4 : end]) != struct.unpack_from(">I", data, end)[0]:
            raise ValueError("Bad PNG checksum")
        if kind == b"IDAT":
            compressed.extend(data[i + 8 : end])
        i = end + 4
    if kind != b"IEND" or data[24] != 8 or data[25] not in (2, 6):
        raise ValueError("Unexpected capture format")
    raw = zlib.decompress(compressed)
    if len(raw) != height * (width * (4 if data[25] == 6 else 3) + 1):
        raise ValueError("Truncated preview")
    if len(compressed) < width * height // 35:
        raise ValueError("Nearly blank preview. Check exposure, shader compilation and the active GPU.")
    return zlib.crc32(raw)


def status():
    return json.loads(STATUS.read_text(encoding="utf8")) if STATUS.exists() else {}


def verify(state):
    if state.get("phase") != "ready" or not state.get("tools_registered"):
        raise RuntimeError(state.get("error") or "Editor has not finished initialization")
    if Path(state["project"]).resolve() != ROOT or not state["level"].startswith("/Game/AnuaBuild/"):
        raise RuntimeError("Status belongs to a different checkout or map")
    check_mcp(state["pid"])
    print(state["engine"], state["level"])
    images = [Path(p).resolve() for p in state["images"]]
    mode = state["mode"]
    width, height, frames = PRESETS[mode] if mode else (0, 0, [])
    if len(images) != len(frames):
        raise RuntimeError("Capture count does not match requested review")
    seen = set()
    for i, (image, (view, seconds)) in enumerate(zip(images, frames)):
        if (
            image.parent.parent != (ROOT / "Saved" / "Reviews").resolve()
            or image.parent != images[0].parent
            or image.name != frame_name(i, view, seconds)
        ):
            raise RuntimeError("Unexpected review file")
        checksum = verify_frame(image, (width, height))
        if checksum in seen:
            raise RuntimeError("Repeated frames. Check the camera and shader clock.")
        seen.add(checksum)
        print(image)
    if mode in ("waves", "motion"):
        page = images[0].with_name("playback.html")
        if not page.is_file():
            raise RuntimeError("Missing playback page")
        print("Replay locally:", page)


def request_stop():
    state = status()
    token = state.get("session", "")
    if (
        not state.get("offscreen")
        or not re.fullmatch("[0-9a-f]{32}", token)
        or Path(state["project"]).resolve() != ROOT
        or state.get("phase") not in ("ready", "failed")
    ):
        raise RuntimeError("No idle offscreen session for this checkout")
    request = STATUS.with_name("Stop-" + token)
    request.touch(exist_ok=False)
    try:
        for _ in range(60):
            time.sleep(0.25)
            latest = status()
            if latest.get("session") != token:
                raise RuntimeError("Editor session changed")
            if latest.get("phase") == "stopping":
                print("Graceful shutdown requested for editor", state["pid"])
                return
            if not request.exists() and latest.get("stop_error"):
                raise RuntimeError(latest["stop_error"])
        raise RuntimeError("No acknowledgement from the offscreen editor")
    finally:
        request.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", type=Path)
    parser.add_argument("action", choices=["start", "status", "view", "stop"], default="start", nargs="?")
    args = parser.parse_args()
    exe = editor_path(args.engine)
    if args.action == "stop":
        request_stop()
        return
    if args.action == "status":
        verify(status())
        return
    with socket.socket() as sock:
        if sock.connect_ex(("127.0.0.1", PORT)) == 0:
            raise RuntimeError("Port in use. Run Beach.cmd status before starting another editor.")
    configure()
    flags = (
        ["-AnuaView"]
        if args.action == "view"
        else [
            "-AnuaHost",
            "-RenderOffScreen",
            "-Unattended",
            "-NoSplash",
            "-NoSound",
            "-NoPause",
            "-ExecCmds=t.IdleWhenNotForeground 0,t.MaxFPS 30",
        ]
    )
    proc = subprocess.Popen(
        [
            str(exe),
            str(ROOT / "AnuaCove.uproject"),
            "-d3d12",
            "-ModelContextProtocolStartServer",
            f"-ModelContextProtocolPort={PORT}",
            *flags,
        ],
        cwd=ROOT,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,
    )
    print("UE 5.9 started. PID", proc.pid, "First shader compilation can take several minutes.", flush=True)
    last = ""
    for _ in range(900):
        if proc.poll() is not None:
            raise RuntimeError("Editor exited. See Saved/Logs/AnuaCove.log")
        state = status()
        if state.get("pid") == proc.pid:
            phase = state["phase"]
            if phase != last:
                print(phase, flush=True)
                last = phase
            if phase in ("ready", "failed"):
                verify(state)
                return
        time.sleep(2)
    raise TimeoutError("No completion yet. Inspect Saved/Logs/AnuaCove.log and retry status.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("Anua:", exc, file=sys.stderr)
        sys.exit(1)
