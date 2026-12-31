@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0.."
set "UV_LINK_MODE=copy"

echo =====================================================
echo   Zotero Bilingual Reflow - Local Server Launcher
echo =====================================================

set "UV_EXE="
where uv >nul 2>&1
if not errorlevel 1 (
    set "UV_EXE=uv"
    goto :use_uv
)
if exist ".uv\uv.exe" (
    set "UV_EXE=.uv\uv.exe"
    goto :use_uv
)

echo [1/4] Downloading portable uv (no Python pre-install needed)...
if not exist ".uv" mkdir ".uv"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-WebRequest -UseBasicParsing -Uri 'https://astral.sh/uv/install.ps1' -OutFile '.uv\install.ps1'; $env:UV_INSTALL_DIR=(Resolve-Path '.uv').Path; $env:UV_NO_MODIFY_PATH='1'; & '.uv\install.ps1' } catch { exit 1 }"
if exist ".uv\uv.exe" (
    set "UV_EXE=.uv\uv.exe"
    goto :use_uv
)
goto :use_python

:use_uv
if not exist ".venv\Scripts\python.exe" (
    echo [2/4] Setting up isolated Python 3.12 via uv...
    "%UV_EXE%" venv --python 3.12 .venv
    if errorlevel 1 goto :use_python
)
if not exist ".venv\.deps_ok" (
    echo [3/4] Installing backend dependencies...
    "%UV_EXE%" pip install --python ".venv\Scripts\python.exe" -r server\requirements.txt --index-url https://pypi.tuna.tsinghua.edu.cn/simple
    if errorlevel 1 "%UV_EXE%" pip install --python ".venv\Scripts\python.exe" -r server\requirements.txt
    if not errorlevel 1 echo ok > ".venv\.deps_ok"
)
where mineru >nul 2>&1
if not errorlevel 1 goto :run_server
if exist ".venv\Scripts\mineru.exe" goto :run_server
echo [4/4] Installing MinerU CLI (first run may take a few minutes)...
"%UV_EXE%" pip install --python ".venv\Scripts\python.exe" mineru --index-url https://pypi.tuna.tsinghua.edu.cn/simple
if errorlevel 1 "%UV_EXE%" pip install --python ".venv\Scripts\python.exe" mineru
goto :run_server

:use_python
echo [INFO] Falling back to system Python...
where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Neither uv nor Python was found. Please check your network or install Python 3.10+.
    pause
    exit /b 1
)
if not exist ".venv\Scripts\python.exe" python -m venv .venv
if not exist ".venv\.deps_ok" (
    echo [3/4] Installing backend dependencies...
    ".venv\Scripts\pip.exe" install -r server\requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
    if errorlevel 1 ".venv\Scripts\pip.exe" install -r server\requirements.txt
    if not errorlevel 1 echo ok > ".venv\.deps_ok"
)
where mineru >nul 2>&1
if not errorlevel 1 goto :run_server
if exist ".venv\Scripts\mineru.exe" goto :run_server
echo [4/4] Installing MinerU CLI...
".venv\Scripts\pip.exe" install mineru -i https://pypi.tuna.tsinghua.edu.cn/simple
if errorlevel 1 ".venv\Scripts\pip.exe" install mineru

:run_server
if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Failed to create .venv Python environment.
    pause
    exit /b 1
)
if not exist "server\config.json" copy "server\config.example.json" "server\config.json" >nul

echo.
echo Local backend is starting. Keep this window open while translating:
".venv\Scripts\python.exe" server\server.py
pause
