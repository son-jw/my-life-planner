@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 20 or newer. & pause & exit /b 1)
echo Open http://127.0.0.1:8080 in your browser.
node scripts/serve.js
pause
