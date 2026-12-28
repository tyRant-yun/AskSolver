[CmdletBinding(DefaultParameterSetName='App')]
param(
 [Parameter(Mandatory,ParameterSetName='App')][string]$Go,
 [Parameter(Mandatory,ParameterSetName='App')][string]$Modules,
 [Parameter(ParameterSetName='App')][string]$PolicyPayload,
 [Parameter(ParameterSetName='App')][string]$CompactSha256,
 [Parameter(Mandatory,ParameterSetName='Window')][switch]$WindowOnly,
 [Parameter(Mandatory)][string]$CefRoot,
 [Parameter(Mandatory)][string]$Build,
 [Parameter(Mandatory)][string]$Output,
 [string]$Cmake='cmake',
 [ValidateSet('Visual Studio 17 2022','Visual Studio 18 2026')][string]$CmakeGenerator='Visual Studio 17 2022'
)
$ErrorActionPreference='Stop'
$extra=@()
if([bool]$PolicyPayload -ne [bool]$CompactSha256){throw 'Use PolicyPayload with CompactSha256'}
if($PolicyPayload){$extra=@((Resolve-Path -LiteralPath $PolicyPayload).Path,$CompactSha256.ToLowerInvariant())}
$Output=[IO.Path]::GetFullPath($Output)
$Build=[IO.Path]::GetFullPath($Build)
$CefRoot=(Resolve-Path -LiteralPath $CefRoot).Path
if(!$WindowOnly){$Modules=(Resolve-Path -LiteralPath $Modules).Path}
if(Test-Path -LiteralPath $Output){throw 'Use a fresh output directory'}
if(!(Select-String -LiteralPath "$CefRoot/include/cef_version.h" -Pattern 'CEF_VERSION "150\.0\.26\+g3457369\+chromium-150\.0\.7871\.323"')){throw 'Unexpected CEF version'}
$env:_CL_='/MP4'
& $Cmake -S $CefRoot -B "$Build/sdk-build" -G $CmakeGenerator -A x64 -DUSE_ATL=OFF -DUSE_SANDBOX=ON -DCEF_DEBUG_INFO_FLAG=/Z7
if($LASTEXITCODE){throw 'Could not configure CEF wrapper'}
& $Cmake --build "$Build/sdk-build" --config Release --target libcef_dll_wrapper --parallel 3
if($LASTEXITCODE){throw 'Could not build CEF wrapper'}
$wrapper="$Build/sdk-build/libcef_dll_wrapper/Release/libcef_dll_wrapper.lib"
& $Cmake -S $PSScriptRoot -B "$Build/window-build" -G $CmakeGenerator -A x64 "-DCEF_ROOT=$CefRoot" "-DCEF_WRAPPER=$wrapper"
if($LASTEXITCODE){throw 'Could not configure Win32 client'}
& $Cmake --build "$Build/window-build" --config Release --target AskSolverWindow
if($LASTEXITCODE){throw 'Could not build Win32 client'}
$window=Join-Path $Output 'window'
New-Item -ItemType Directory -Path "$window/locales" | Out-Null
Copy-Item -LiteralPath "$Build/window-build/Release/AskSolverWindow.dll" -Destination $window
Copy-Item -LiteralPath "$CefRoot/Release/bootstrap.exe" -Destination "$window/AskSolverWindow.exe"
Get-ChildItem -LiteralPath "$CefRoot/Release" -File -Exclude '*.exe','*.lib' | Copy-Item -Destination $window
Get-ChildItem -LiteralPath "$CefRoot/Resources" -File | Copy-Item -Destination $window
Get-ChildItem -Path "$CefRoot/Resources/locales/zh-CN*.pak","$CefRoot/Resources/locales/en-US*.pak" | Copy-Item -Destination "$window/locales"
Copy-Item -LiteralPath "$CefRoot/LICENSE.txt","$CefRoot/CREDITS.html" -Destination $window
if($WindowOnly){
 Write-Output $window
 return
}
Push-Location "$PSScriptRoot/.."
try {
 $env:GOCACHE="$Build/gocache"
 $env:GOPATH="$Build/gopath"
 $env:GOWORK='off'
 $env:GOTOOLCHAIN='local'
 $env:GOPROXY='off'
 $env:CGO_ENABLED='0'
 foreach($key in @("NODE_OPTIONS","NODE_PATH","VITE_COMPACT_TRIAL")){
   [Environment]::SetEnvironmentVariable($key,$null)
 }
 $base=Join-Path $Build ("product-"+[guid]::NewGuid().ToString("N"))
 node build.mjs $base $Modules @extra
 if($LASTEXITCODE){throw 'Could not build frontend and service'}
 Get-ChildItem -LiteralPath $base -Exclude Run.cmd | Copy-Item -Destination $Output -Recurse
 & $Go build -tags nativecef -buildvcs=false -trimpath -ldflags="-s -w -H=windowsgui" -o "$Output/AskSolver.exe" .
 if($LASTEXITCODE){throw 'Could not build Go supervisor'}
 Write-Output "$Output/AskSolver.exe"
} finally {Pop-Location}
