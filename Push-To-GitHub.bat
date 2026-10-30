@echo off
title Push to GitHub - bengessert-ui/twitch-chat-tts
cd /d "%~dp0"
echo ========================================================
echo  Twitch Chat TTS - Code zu GitHub hochladen
echo  Repository: https://github.com/bengessert-ui/twitch-chat-tts
echo ========================================================
echo.
echo Fuehre git push aus... (Falls noetig, oeffnet sich dein Browser zum 1-Klick Login)
git push -u origin main
echo.
echo Fertig! Druecke eine beliebige Taste zum Beenden.
pause >nul
