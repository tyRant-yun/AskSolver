param(
 [string]$Go="go",
 [string]$Modules="$PSScriptRoot/../../../node_modules",
 [string]$Output="$PSScriptRoot/build/app",
 [string]$PolicyPayload,
 [string]$CompactSha256
)
$ErrorActionPreference='Stop'
$extra=@()
if([bool]$PolicyPayload -ne [bool]$CompactSha256){throw 'Use PolicyPayload with CompactSha256'}
if($PolicyPayload){$extra=@((Resolve-Path -LiteralPath $PolicyPayload).Path,$CompactSha256.ToLowerInvariant())}
$Output=[IO.Path]::GetFullPath($Output)
$Modules=(Resolve-Path -LiteralPath $Modules).Path
if(Test-Path -LiteralPath $Output){throw 'Choose a fresh output. Keep the previous dev-workspace.'}
$null=New-Item -ItemType Directory -Path $Output
Push-Location $PSScriptRoot
try{
  $env:GOWORK=(Resolve-Path "$PSScriptRoot/../go.work").Path
  $env:GOTOOLCHAIN='local'
  $env:GOPROXY='off'
  $env:CGO_ENABLED='0'
  $env:GOCACHE="$PSScriptRoot\build\cache"
  $env:GOPATH="$PSScriptRoot\build\gopath"
  $env:GOTELEMETRY='off'
  foreach($k in @("NODE_OPTIONS","NODE_PATH","VITE_COMPACT_TRIAL")){
    [Environment]::SetEnvironmentVariable($k,$null)
  }
  & $Go build -buildvcs=false -trimpath -o "$Output/AskSolver-Go.exe" .
  if($LASTEXITCODE){throw 'Go host build failed'}
  node "$PSScriptRoot/build.mjs" $Output $Modules @extra
  if($LASTEXITCODE){throw 'Product build failed'}
  Write-Output "$Output\Run.cmd"
}finally{Pop-Location}
