@echo off
setlocal
cd /d "%~dp0.."
echo Starting OverTheNexus from "%~dp0"
echo.
if not exist "OverTheNexus-core.exe" (
  echo ERROR: OverTheNexus-core.exe is not in the folder above this one.
  echo Unzip the whole package again and keep the exe next to the "app" folder.
  echo.
  pause
  exit /b 1
)
"OverTheNexus-core.exe"
echo.
echo OverTheNexus has stopped. Exit code: %ERRORLEVEL%
if exist "OverTheNexus.log" (
  echo ---- OverTheNexus.log ----
  type "OverTheNexus.log"
  echo -------------------------
)
echo.
echo Copy the text in this window and send it back.
pause
