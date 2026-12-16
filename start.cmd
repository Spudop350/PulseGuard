@echo off
setlocal
cd /d "%~dp0"
set "PYTHONEXE=%~dp0..\work\py\python.exe"
if exist "%PYTHONEXE%" goto serve
set "PYTHONEXE=%~dp0.venv\Scripts\python.exe"
if not exist "%PYTHONEXE%" py -3.12 -m venv .venv
if not exist "%PYTHONEXE%" goto missing
"%PYTHONEXE%" -m pip install -r requirements.txt
if errorlevel 1 goto failed
:serve
echo Open http://127.0.0.1:5050 when Flask is ready. Press Ctrl+C to stop.
"%PYTHONEXE%" -B backend\app.py
if errorlevel 1 goto failed
exit /b 0
:missing
echo Install 64-bit Python 3.12 and the py launcher, then try again.
:failed
pause
exit /b 1
