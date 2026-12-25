@echo off
title VNGKBible
node "%~dp0..\tools\serve.js" %*
if errorlevel 1 pause
