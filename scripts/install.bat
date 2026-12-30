@echo off
chcp 65001 >nul
cd /d "%~dp0.."

echo =====================================================
echo   Zotero Bilingual Reflow - Windows Environment Setup
echo =====================================================

where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python not found in PATH. Please install Python 3.10+ first.
    pause
    exit /b 1
)

if not exist ".venv" (
    echo [1/3] Creating virtual environment in .venv ...
    python -m venv .venv
)

echo [2/3] Installing backend dependencies ...
".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\pip.exe" install -r server\requirements.txt

echo [3/3] Creating default server\config.json if missing ...
if not exist "server\config.json" (
    copy "server\config.example.json" "server\config.json" >nul
)

echo.
echo [DONE] Backend dependencies installed!
echo Note: Make sure MinerU CLI is installed in this venv or available in PATH.
echo Run scripts\start_server.bat to start the local backend.
pause
