@echo off
cd /d "%~dp0"
call npm install
if errorlevel 1 goto failed
call npm run build
if errorlevel 1 goto failed
call npm run preview -- --open --port 4173 --strictPort
exit /b %errorlevel%
:failed
pause
exit /b 1
