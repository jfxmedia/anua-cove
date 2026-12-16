@echo off
setlocal
set "UE=%UE_5_9_ROOT%"
if not defined UE for /f "tokens=2,*" %%A in ('reg query "HKLM\SOFTWARE\EpicGames\Unreal Engine\5.9" /v InstalledDirectory 2^>nul') do set "UE=%%B"
if not defined UE set "UE=%ProgramFiles%\Epic Games\UE_5.9"
set "PY=%UE%\Engine\Binaries\ThirdParty\Python3\Win64\python.exe"
if not exist "%PY%" (
  echo Cannot find Unreal 5.9's Python. Set UE_5_9_ROOT to the folder containing Engine.
  exit /b 1
)
"%PY%" -I "%~dp0host.py" "%UE%" %*
if errorlevel 1 exit /b 1
