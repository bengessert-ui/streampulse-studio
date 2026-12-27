@echo off
title Push to GitHub - bengessert-ui/streampulse-studio
cd /d "%~dp0"
echo ========================================================
echo  StreamPulse Studio - Code zu GitHub hochladen
echo  Repository: https://github.com/bengessert-ui/streampulse-studio
echo ========================================================
echo.
echo Fuehre git push aus...
git push -u origin main
echo.
echo Fertig! Druecke eine beliebige Taste zum Beenden.
pause >nul
