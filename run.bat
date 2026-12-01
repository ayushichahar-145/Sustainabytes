@echo off
setlocal
cd /d "%~dp0"

if exist ".venv\Scripts\python.exe" goto use_project_env
if exist "venv\Scripts\python.exe" goto use_project_env

where py >nul 2>nul
if not errorlevel 1 (
    py -3 --version >nul 2>nul
    if not errorlevel 1 goto use_launcher
)

where python >nul 2>nul
if not errorlevel 1 (
    python --version >nul 2>nul
    if not errorlevel 1 goto use_python
)

echo Python was not found. Install Python 3 and try again.
pause
exit /b 1

:use_project_env
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" "venv\app.py"
) else (
    "venv\Scripts\python.exe" "venv\app.py"
)
goto finished

:use_launcher
py -3 venv\app.py
goto finished

:use_python
python venv\app.py

:finished
echo.
pause
