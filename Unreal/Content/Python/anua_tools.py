"""Project-specific tools exposed through the UE 5.9 native MCP server."""

import json
import unreal
import toolset_registry
from toolset_registry.registration import Registration
import anua_host


@unreal.uclass()
class AnuaBeachTools(unreal.ToolsetDefinition):
    """Build and visually review the Anua beach in this editor."""

    @toolset_registry.tool_call(mode=unreal.ToolAccessMode.READ)
    @staticmethod
    def beach_status() -> str:
        """Get job status, engine version, project, level, image paths and errors."""
        return json.dumps(anua_host.state)

    @toolset_registry.tool_call(mode=unreal.ToolAccessMode.WRITE)
    @staticmethod
    def build_beach() -> str:
        """Build or reopen the versioned shore and capture it. Poll beach_status."""
        return anua_host.queue(True, "quick")

    @toolset_registry.tool_call(mode=unreal.ToolAccessMode.WRITE)
    @staticmethod
    def review_beach(mode: str) -> str:
        """Capture the loaded shore and poll beach_status for image paths.

        Args:
            mode: quick for one still, waves for 12 samples, motion for 48 frames or detail for three 1080p views.
        """
        return anua_host.queue(False, mode)


registration = Registration([AnuaBeachTools])
