import traceback
import unreal
import anua_host

try:
    from anua_tools import registration

    registration.register()
    anua_host.state["tools_registered"] = True
except Exception:
    anua_host.state["tools_registered"] = False
    unreal.log_error(traceback.format_exc())

switches = unreal.SystemLibrary.get_command_line().lower().split()
if "-anuahost" in switches:
    anua_host.state["offscreen"] = True
    unreal.register_slate_post_tick_callback(anua_host.watch_for_stop)
    anua_host.queue(True, "quick")
elif "-anuaview" in switches:
    anua_host.queue(True, None)
