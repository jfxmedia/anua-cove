@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Keep the game in a separate Chrome instance. No Windows settings are changed.
if not defined LOCALAPPDATA goto profile_error
set "browser="
for %%D in ("%ProgramW6432%" "%ProgramFiles%" "%ProgramFiles(x86)%" "%LOCALAPPDATA%") do (
    if not defined browser if not "%%~D"=="" if exist "%%~D\Google\Chrome\Application\chrome.exe" set "browser=%%~D\Google\Chrome\Application\chrome.exe"
)
if not defined browser goto chrome_error

start "Anua Cove" "%browser%" --user-data-dir="%LOCALAPPDATA%\AnuaCove\Chrome" --force-high-performance-gpu --window-size=1400,840 --no-first-run --no-default-browser-check --app="https://anua-cove.jesf777.workers.dev/pc/"
if errorlevel 1 goto chrome_error
exit /b 0

:profile_error
echo The Windows local app data folder is unavailable. The game did not start.
pause
exit /b 1

:chrome_error
echo Could not start Google Chrome. See the manual shortcut in the included guide.
pause
exit /b 1
