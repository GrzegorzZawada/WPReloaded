@echo off
rem Installs or updates WPReloaded on a Windows 10 Mobile phone connected by USB.
rem Uses WinAppDeployCmd.exe from the Windows 10 SDK. Visual Studio is not needed.
setlocal
title WPReloaded installer

rem The SDK's USB service makes the connected phone reachable at this address.
set "PHONE=127.0.0.1"
set "APP_ID=d8631b7e-9a9d-49d3-b97c-2c2ba9195c4b"

rem A Release ARM build in Visual Studio puts WPReloaded_<version>_ARM.appx in this folder.
rem Unpacking a new ZIP over an old one leaves several here, so take the highest version.
set "VERSION="
for %%F in ("%~dp0WPReloaded_*_ARM.appx") do for /f "tokens=2 delims=_" %%V in ("%%~nF") do call :keep_higher %%V
if not defined VERSION goto no_package
set "PACKAGE=%~dp0WPReloaded_%VERSION%_ARM.appx"

set "DEPS="
for %%F in ("%~dp0Dependencies\*.appx") do call set DEPS=%%DEPS%% "%%~fF"
if defined DEPS set DEPS=-dependency%DEPS%

rem Any SDK version will do, but prefer 15063, the last one made for phones.
set "SDK=%ProgramFiles(x86)%\Windows Kits\10\bin"
set "TOOL="
for /d %%D in ("%SDK%\10.*") do if exist "%%~D\x86\WinAppDeployCmd.exe" set "TOOL=%%~D\x86\WinAppDeployCmd.exe"
if exist "%SDK%\10.0.15063.0\x86\WinAppDeployCmd.exe" set "TOOL=%SDK%\10.0.15063.0\x86\WinAppDeployCmd.exe"
if not defined TOOL goto no_tool

echo Looking for the phone...
set "MODEL="
rem Without "call", the brackets in "Program Files (x86)" would end this command early.
for /f "tokens=1,2,*" %%A in ('call "%TOOL%" devices 5') do if "%%A"=="%PHONE%" set "MODEL=phone: %%C"
if not defined MODEL goto no_phone
echo Found %MODEL%

call :read_installed_version
if "%INSTALLED%"=="%VERSION%" goto already_installed
set "VERB=install"
if defined INSTALLED set "VERB=update"
if defined INSTALLED echo WPReloaded %INSTALLED% is on the phone and will be updated.
echo.

echo Installing WPReloaded %VERSION%. Keep the phone unlocked...
"%TOOL%" %VERB% -file "%PACKAGE%" %DEPS% -ip %PHONE%
if not "%errorlevel%"=="0" goto failed

rem Ask the phone which version it has now instead of trusting the exit code alone.
call :read_installed_version
if not "%INSTALLED%"=="%VERSION%" goto failed

echo.
echo Done. WPReloaded %VERSION% is in the phone's app list.
echo.
pause
exit /b 0

:already_installed
echo.
echo Nothing was installed. The package in this folder is version %VERSION%, and so is the app on the phone.
echo If you changed the app, give it a higher version:
echo   1. In Visual Studio, open Package.appxmanifest and raise the Version on the Packaging tab.
echo      The version in AssemblyInfo.cs does not count.
echo   2. Rebuild the solution as Release ARM, then run this again.
echo.
pause
exit /b 0

:no_package
echo There is no WPReloaded_VERSION_ARM.appx in this folder.
echo   - If you downloaded WPReloaded, unpack the whole ZIP file first and run Install.cmd from the unpacked folder.
echo   - If you have the source code, rebuild the solution in Visual Studio as Release ARM.
goto stop

:no_tool
echo WinAppDeployCmd.exe was not found. It comes with the Windows 10 SDK, which is free. Install version 10.0.15063 from
echo   https://developer.microsoft.com/windows/downloads/sdk-archive/
echo then run this again. To do without it, see "Install from the phone" in README.txt.
goto stop

:no_phone
echo No phone found. Check these, then run this again:
echo   - The phone is connected to this PC by USB and unlocked.
echo   - Developer mode is on: Settings, Update and security, For developers.
goto stop

:failed
echo.
echo WPReloaded %VERSION% was not installed. Any error above gives the reason.
echo.
echo If it mentions an "unpackaged version", Visual Studio put the app on the phone.
echo Then only Visual Studio can update it: choose Release, ARM and Device there, then Build, Deploy Solution.
echo.
echo Otherwise uninstall the app on the phone, then run this again. That deletes its data, such as being signed in.
goto stop

:stop
echo.
pause
exit /b 1

rem Sets VERSION to the given version if that is higher. Compares number by number,
rem because in the order of the names 1.0.10.0 comes before 1.0.9.0.
:keep_higher
if not defined VERSION set "VERSION=%1"
for /f "tokens=1-8 delims=." %%A in ("%1.%VERSION%") do (
    if %%A lss %%E exit /b
    if %%A gtr %%E set "VERSION=%1" & exit /b
    if %%B lss %%F exit /b
    if %%B gtr %%F set "VERSION=%1" & exit /b
    if %%C lss %%G exit /b
    if %%C gtr %%G set "VERSION=%1" & exit /b
    if %%D gtr %%H set "VERSION=%1"
)
exit /b

rem Sets INSTALLED to the version on the phone, or clears it if the app is not there.
:read_installed_version
set "INSTALLED="
for /f "tokens=2 delims=_" %%V in ('call "%TOOL%" list -ip %PHONE% ^| findstr /b /c:"%APP_ID%_"') do set "INSTALLED=%%V"
exit /b
