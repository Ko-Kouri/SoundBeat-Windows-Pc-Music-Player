@echo off
cd /d "%~dp0"
taskkill /F /IM "Sound Beat.exe" /T >nul 2>&1
taskkill /F /IM electron.exe /T >nul 2>&1
if exist dist rmdir /s /q dist
call npm install
call npm run dist
echo.
echo Done. Installer: dist\Sound Beat Setup 1.0.0.exe
pause
