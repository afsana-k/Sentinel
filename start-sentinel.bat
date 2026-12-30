@echo off
title Sentinel AI launcher
echo Starting Sentinel AI...
echo.

rem 1) Detection models (Python, port 5001) - takes a little while to load
start "Sentinel - model server (5001)" /D "%~dp0model-server" cmd /k python app.py

rem 2) Backend API (Node, port 5000)
start "Sentinel - backend (5000)" /D "%~dp0backend" cmd /k npm run dev

rem 3) Website (Vite, port 5173)
start "Sentinel - website (5173)" /D "%~dp0frontend" cmd /k npm run dev

echo Waiting for the detection models to load...
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 90;$i++){ try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://localhost:5001/ | Out-Null; $ok=$true; break } catch { Start-Sleep 2 } }; if($ok){'Detection models ready.'} else {'Model server is still starting - check its window for errors.'}"

start "" http://localhost:5173/
echo.
echo Sentinel AI is running. Close the three server windows to stop it.
timeout /t 5 >nul
