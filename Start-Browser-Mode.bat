@echo off
title Twitch Chat TTS & Uebersetzer (Browser Mode)
cd /d "%~dp0"
echo ========================================================
echo    Twitch Chat TTS & Uebersetzer (Web & OBS Mode)
echo ========================================================
echo Starte lokalen Server...
start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app=http://127.0.0.1:3333
node src/server.js
pause
