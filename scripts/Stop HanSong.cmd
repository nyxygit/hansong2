@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0hansong.ps1" stop
if errorlevel 1 (
  echo.
  echo Could not stop HanSong. See the message above.
  pause
)
endlocal
