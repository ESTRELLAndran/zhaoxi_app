@echo off
cd /d "%~dp0"
set "PORT=8080"
set "PY=D:\python\python.exe"
if not exist "%PY%" set "PY=python"
start "Zhaoxi local server - keep open while using the app" /min "%PY%" -m http.server %PORT% --bind 127.0.0.1
timeout /t 2 /nobreak >nul
start "" "http://localhost:%PORT%/"
exit
