@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist "node_modules\.bin\vite.cmd" (
    echo Install Node 24 and run npm ci in this folder first.
    goto setup
)
if not exist "dist\index.html" (
    echo Run npm run build in this folder first.
    goto setup
)
if /i "%~1"=="--check" (
    call "node_modules\.bin\vite.cmd" --version
    goto done
)
echo 92nd Minute - leave this window open while playing.
echo Press Ctrl+C to close the local server.
call "node_modules\.bin\vite.cmd" preview --host 127.0.0.1 --port 4384 --open
:done
set "result=%errorlevel%"
popd
exit /b %result%
:setup
popd
if /i not "%~1"=="--check" pause
exit /b 1
