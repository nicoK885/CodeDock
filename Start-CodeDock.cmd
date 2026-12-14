@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || goto :no_node
if exist "dist\.codedock-release.json" if exist "dist\sw.js" goto :serve
if not exist "node_modules\.bin\vite.cmd" (
  call npm ci
  if errorlevel 1 goto :failed
)
call npm run build
if errorlevel 1 goto :failed
:serve
node scripts\serve.mjs --open
if errorlevel 1 goto :failed
exit /b 0
:no_node
echo Bitte zuerst Node.js 24 LTS mit npm installieren.
:failed
echo CodeDock konnte nicht gestartet werden.
pause
exit /b 1
