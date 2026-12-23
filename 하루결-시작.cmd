@echo off
setlocal
pushd "%~dp0"
set "PDS_RUNTIME="
for /f "usebackq delims=" %%i in (`powershell.exe -NoProfile -Command "(Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Select-Object -First 1).InstallLocation"`) do if exist "%%i\dependencies\node\bin\node.exe" set "PDS_RUNTIME=%%i\dependencies\node\bin\node.exe"
if not defined PDS_RUNTIME set "PDS_RUNTIME=node.exe"
"%PDS_RUNTIME%" launch.mjs
if errorlevel 1 pause
popd
endlocal
