@echo off
REM Windows: double-click to start Ziying
cd /d "%~dp0"
uv run ziying %*
pause
