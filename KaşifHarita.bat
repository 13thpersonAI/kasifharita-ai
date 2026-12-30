@echo off
setlocal
set "ROOT=%~dp0"
if exist "%ROOT%backend\.venv\Scripts\pythonw.exe" (
    start "" "%ROOT%backend\.venv\Scripts\pythonw.exe" "%ROOT%launcher\kasifharita_desktop.py"
) else if exist "%ROOT%backend\.venv\Scripts\python.exe" (
    start "" "%ROOT%backend\.venv\Scripts\python.exe" "%ROOT%launcher\kasifharita_desktop.py"
) else (
    echo [KaşifHarita] Python sanal ortamı (backend\.venv) bulunamadı.
    pause
    exit /b 1
)
endlocal
