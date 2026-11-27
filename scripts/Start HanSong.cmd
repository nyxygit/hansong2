@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0hansong.ps1" start
if errorlevel 1 (
  echo.
  echo Could not start HanSong. See the message above.
  pause
)
endlocal
