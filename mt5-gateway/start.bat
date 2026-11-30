@echo off
cd /d "%~dp0"
rem supervisor.py runs uvicorn on 127.0.0.1:18765 and restarts it if it hangs
python supervisor.py
