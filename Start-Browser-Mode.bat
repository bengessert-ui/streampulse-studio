@echo off
title StreamPulse Studio (Browser & OBS Mode)
cd /d "%~dp0"
echo ========================================================
echo    StreamPulse Studio - Web & OBS Server Mode
echo ========================================================
echo Starte lokalen Server auf http://127.0.0.1:3333 ...
start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app=http://127.0.0.1:3333
node src/server.js
pause
