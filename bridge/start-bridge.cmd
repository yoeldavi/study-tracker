@echo off
rem Connects Algo Bootcamp to the study tracker. Close the minimized window to stop.
start "Study tracker bridge" /min node "%~dp0bridge.mjs"
