@echo off
setlocal
cd /d "%~dp0.."
echo Checking the game files and the network port...
echo.
"OverTheNexus-core.exe" --check
echo.
echo A message box should have appeared with the result.
echo If it did not, send me the text in this window.
pause
