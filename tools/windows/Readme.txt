ANUA COVE  |  Windows game launcher

Extract both files, then double-click Anua Cove.cmd. You can move the CMD
file to your desktop. It only starts installed Google Chrome. The PC game
opens at /pc/ on the Anua site. Reload or relaunch to pick up releases.
The small version under the game name matches the other live pages.
The original launcher opening / also works in Windows Chrome app mode.

The launcher requests a landscape window of 1400 by 840 (5:3) each time
you start it. For 4:3, change 1400,840 to 1200,900 in the CMD file. Close
all game windows first. Chrome or Windows may clamp the size to your work
area or restore a maximized window. Ordinary tabs keep their current size.

Your everyday Chrome windows can stay open. Leave the Windows GPU preference
for Google Chrome at its previous setting. Do not set Chrome's global GPU
flag. This shortcut requests the high-performance GPU for a new instance
dedicated to Anua Cove. It cannot turn on a GPU disabled by the laptop.

Press M to check WebGPU and the graphics adapter. Chrome can limit
the model details. The PC window starts at the western beach and uses
enhanced WebGL 2 if WebGPU cannot start. Close settings and press B
to run the 40-second coast walk.
For a direct comparison, match the internal resolution and first-person
view of your previous run. Copy summary keeps the results local.

Close the game window when finished. The GPU request applies to all windows
in this separate instance, so use it only for the game. Launch it with this
file each time. An app installed from your regular Chrome shares that
browser's GPU selection. There is no need to sign in to Chrome.

Chrome keeps the game's own cookies, settings, clock and cache under
%LOCALAPPDATA%\AnuaCove\Chrome. Your existing profile is separate. No
Windows graphics preferences, startup items or drivers are changed.
The launcher has no installer or update service. Reload to get a release.

MANUAL SHORTCUT

You can use a normal Windows shortcut instead of the CMD file. In regular
Chrome, open chrome://version and copy the Executable Path. Put the quoted
path first in the shortcut target, followed by a space and these arguments
on the same line.

--user-data-dir="%LOCALAPPDATA%\AnuaCove\Chrome" --force-high-performance-gpu --window-size=1400,840 --no-first-run --no-default-browser-check --app="https://anua-cove.jesf777.workers.dev/pc/"

If the game still reports Intel, check that your AC adapter is plugged in
and the NVIDIA GPU is available. On supported ASUS models, Armoury Crate
Eco mode disables the discrete GPU. Standard allows hybrid graphics.
Close only the dedicated game windows and launch the game again after any
change. Browser versions, device policies and power modes can affect GPU
selection. If the browser is managed, follow your organization's policies.
