#requires -Version 7.4
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Commit,
  [Parameter(Mandatory)][string]$Output,
  [Parameter(Mandatory)][string]$Node,
  [Parameter(Mandatory)][string]$Go,
  [Parameter(Mandatory)][string]$Cmake,
  [Parameter(Mandatory)][string]$CefRoot,
  [Parameter(Mandatory)][string]$Cache,
  [Parameter(Mandatory)][string]$EngineSeed,
  [Parameter(Mandatory)][string]$CoreSource,
  [Parameter(Mandatory,ParameterSetName='Test')][switch]$TemporarySigning,
  [Parameter(Mandatory,ParameterSetName='Release')][ValidateRange(1,999999999)][int]$Sequence,
  [Parameter(Mandatory,ParameterSetName='Release')][string]$UpdatePublicKey,
  [ValidateSet('Visual Studio 17 2022','Visual Studio 18 2026')][string]$CmakeGenerator='Visual Studio 17 2022'
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = (Resolve-Path "$PSScriptRoot/../../..").Path
Set-Location $root
function Assert-Checkout {
  if ($Commit -cnotmatch '^[a-f0-9]{40}$' -or (git rev-parse HEAD) -cne $Commit -or (git status --porcelain)) {
    throw 'Use a clean checkout of the specified revision'
  }
}
Assert-Checkout
$version=(Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version
# Disposable QA tickets never allocate a production update sequence.
if ($TemporarySigning) { $Sequence = if ($version -eq '0.4.0') { 1 } else { 2 } }
foreach ($path in $Output,$Cache,$Node,$Go,$Cmake,$CefRoot,$EngineSeed,$CoreSource) {
  if (![IO.Path]::IsPathFullyQualified($path)) { throw "Use an absolute path: $path" }
}
$Output = [IO.Path]::GetFullPath($Output)
if (!$IsWindows -or (Test-Path -LiteralPath $Output)) { throw 'Use a fresh output on Windows' }
if ((Get-FileHash -LiteralPath $Node).Hash -ne '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e') {
  throw 'Expected the reviewed Windows x64 Node 24.24.0'
}
# Bind the extracted SDK used by CMake to the reviewed minimal archive.
# SHA-256 over ordinal relative path, NUL, lowercase file SHA-256 and LF.
$CefRoot=(Resolve-Path -LiteralPath $CefRoot).Path
$paths=foreach ($entry in Get-ChildItem -LiteralPath $CefRoot -Recurse -Force) {
  if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected redirect in CEF SDK' }
  if (!$entry.PSIsContainer) { [IO.Path]::GetRelativePath($CefRoot,$entry.FullName).Replace('\','/') }
}
[Array]::Sort($paths,[StringComparer]::Ordinal)
$inventory=[Text.StringBuilder]::new()
foreach ($relative in $paths) {
  $hash=(Get-FileHash -LiteralPath (Join-Path $CefRoot $relative) -Algorithm SHA256).Hash.ToLowerInvariant()
  [void]$inventory.Append($relative).Append([char]0).Append($hash).Append([char]10)
}
$cefDigest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($inventory.ToString())))
if ($paths.Count -ne 974 -or $cefDigest -ne '665e48fb5b4c209203cf3dc8589201532e7e03ae0eaa53d84d8c35624a3ec8cc') {
  throw 'Expected the unmodified CEF 150.0.26 Windows x64 minimal SDK'
}
Write-Output "CEF SDK $($paths.Count) files $cefDigest"
foreach ($key in 'NODE_OPTIONS','NODE_PATH','GOFLAGS','ESBUILD_BINARY_PATH','PYTHONPATH','PYTHONHOME') {
  [Environment]::SetEnvironmentVariable($key,$null)
}
Get-ChildItem Env:VITE_* | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name,$null) }
$env:GOAMD64='v1'
$env:NODE_ENV='production'
[Environment]::SetEnvironmentVariable('GOROOT',$null)
$env:GOENV='off'
$env:GOTOOLCHAIN='local'
$env:GOPROXY='off'
$env:CGO_ENABLED='0'
$env:GOOS='windows'
$env:GOARCH='amd64'
$env:GOCACHE=Join-Path $Cache 'go'
$env:GOPATH=Join-Path $Cache 'gopath'
$env:GOWORK=(Resolve-Path desktop/go/go.work).Path
$modules=(Resolve-Path node_modules).Path
$pin=& $Node --input-type=module -e 'import {compactPin} from "./runtime/go-solver-assets.ts"; console.log(compactPin.pin)'
if ($pin -cnotmatch '^[a-f0-9]{64}$') { throw 'Missing Compact manifest pin' }
$payload=Join-Path $Output 'payload'
New-Item -ItemType Directory -Path $Output | Out-Null
& $Go version
& $Node --import tsx scripts/verify-notices.ts --local
if (!$TemporarySigning) {
  # Operator-only gate. A release requires live fresh notices and a reviewed, separate public pin.
  $UpdatePublicKey=(Resolve-Path -LiteralPath $UpdatePublicKey).Path
  & $Node --import tsx scripts/verify-notice-pins.ts $UpdatePublicKey
}
& "$PSScriptRoot/../host/native/build.ps1" -WindowOnly -CefRoot $CefRoot -Cmake $Cmake -CmakeGenerator $CmakeGenerator -Build $Cache -Output "$Output/native" *> "$Output/native.log"
& $Node desktop/go/host/build.mjs $payload $modules $EngineSeed $pin --product $CoreSource > "$Output/build.log"
Move-Item -LiteralPath "$Output/native/window" -Destination $payload
$goRoot=& $Go env GOROOT
Copy-Item -LiteralPath "$goRoot/LICENSE" -Destination "$payload/GO-LICENSE.txt"
Copy-Item -LiteralPath "$goRoot/PATENTS" -Destination "$payload/GO-PATENTS.txt"
& $Go build -buildvcs=false -tags nativecef,product -trimpath -ldflags="-s -w -H=windowsgui" -o "$payload/AskSolver.exe" ./desktop/go/host
# Only newly compiled images. This precedes the ZIP inventory and ticket hashes.
& $Node desktop/build-brand-icon.mjs "$payload/window/asksolver.ico" --playwright
& $Go run -buildvcs=false -tags pack ./desktop/go/launcher brand-host $payload
foreach ($file in 'research.cjs','runtime/game/practice-rules.py','runtime/bot-sixmax/worker.py','runtime/bot-sixmax/package/manifest.json','runtime/bot-sixmax/package/sixmax_bot/tables/reference-100bb-v1.json','runtime/bot-sixmax/package/sixmax_bot/tables/model-v1.json','runtime/bot-sixmax/package/sixmax_bot/tables/source-v1.json','runtime/SIXMAX-NOTICE.md','paired-core/node_lock/__main__.py','INSTALL-AGENT.md','skills/asksolver-research/SKILL.md','skills/asksolver-research/scripts/Find-AskSolver.ps1','NODE-LICENSE.txt','JAVASCRIPT-NOTICES.txt','CORRESPONDING-SOURCE.md','solver-build.json') {
  if (!(Get-Item -LiteralPath "$payload/$file").Length) { throw "Missing $file" }
}
Assert-Checkout
if (!$TemporarySigning) {
  & $Node desktop/desktop-release.mjs pack $Go $UpdatePublicKey $Sequence "v$version" $Commit $payload "$Output/stage"
  return
}
& $Node "$PSScriptRoot/rehearse.mjs" $Go $Output $Commit $Sequence
& "$PSScriptRoot/assemble.ps1" -Sequence $Sequence -Node $Node -Output $Output -Commit $Commit -PublicKey "$Output/test-public.pem"
& "$PSScriptRoot/smoke.ps1" -Output $Output
Assert-Checkout
