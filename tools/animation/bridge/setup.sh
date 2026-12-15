#!/usr/bin/env bash
# Register only inside the caller's private directory, never a global Codex profile.
set -eu
umask 077
if [ "$#" != 2 ] || [ ! -f "$1" ] || [[ "$1" != *.blend ]]; then
  echo "Usage: bash setup.sh /path/to/Traveler.blend /private/path/to/animation-codex" >&2
  exit 1
fi
command -v blender >/dev/null
command -v codex >/dev/null
python3 -I -c 'import mcp.server.fastmcp'
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$2"
export CODEX_HOME="$(cd "$2" && pwd)"
if [ "$CODEX_HOME" = "$HOME/.codex" ] ||
    { [ -e "$CODEX_HOME/config.toml" ] && [ ! -f "$CODEX_HOME/.anua-animation" ]; }; then
  echo "Choose a dedicated Codex home" >&2
  exit 1
fi
touch "$CODEX_HOME/.anua-animation"
codex mcp add anua-blender -- "$(command -v python3)" -I "$here/server.py" "$(realpath "$1")"
codex mcp get anua-blender
