# Windows only; use a trusted packaged stage. No sign/install/network/solver jobs.
param([Parameter(Mandatory=$true)][string]$BaseStage,[Parameter(Mandatory=$true)][string]$EvidenceDirectory)
$ErrorActionPreference='Stop'
$stage=(Resolve-Path -LiteralPath $BaseStage).Path
$out=[IO.Path]::GetFullPath($EvidenceDirectory)
if(Test-Path -LiteralPath $out){throw 'Fresh evidence destination required'}
New-Item -ItemType Directory -Path $out | Out-Null
$payload=Join-Path $out 'payload'
New-Item -ItemType Directory -Path $payload | Out-Null
Get-ChildItem -LiteralPath "$stage\payload" | Copy-Item -Destination $payload -Recurse
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$base=@('/nologo','/codepage:65001','/platform:x64',"/win32icon:$stage\AskSolver.ico",'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll')
& $csc @base /target:exe "/out:$out\cover.exe" "$PSScriptRoot\StartupCover.cs" "$PSScriptRoot\test-startup-cover.cs"
if($LASTEXITCODE){throw 'Native cover render compile failed'}
& "$out\cover.exe" $out
if($LASTEXITCODE){throw 'Native cover render failed'}
# Noncompact probe avoids the live app's mutex; UPDATE_TEST pins only its temporary state.
# --probe exits before update traffic. The existing local editor-ready message must be delivered.
$probe=@('/target:winexe','/define:RIVERLINE_PRODUCT,RIVERLINE_PARALLEL_CPU,RIVERLINE_UPDATES,RIVERLINE_UPDATE_TEST',
  "/out:$payload\Startup-Probe.exe", "/reference:$payload\Microsoft.Web.WebView2.Core.dll", "/reference:$payload\Microsoft.Web.WebView2.WinForms.dll",
  '/reference:System.Web.Extensions.dll', "$PSScriptRoot\StartupCover.cs", "$PSScriptRoot\IndependentCpuDesktop.cs",
  "$stage\BuildPin.cs", "$stage\ReleasePin.cs", "$PSScriptRoot\UpdateStore.cs", "$PSScriptRoot\UpdateDelta.cs", "$PSScriptRoot\DesktopUpdates.cs")
& $csc @base @probe
if($LASTEXITCODE){throw 'Native startup probe compile failed'}
$prior=$env:RIVERLINE_UPDATE_TEST_HOME
try {
    $env:RIVERLINE_UPDATE_TEST_HOME=Join-Path $out 'update-test'
    $id='probe-'+[guid]::NewGuid().ToString('N')
    $probeHome=Join-Path $env:RIVERLINE_UPDATE_TEST_HOME "updates-v1\$id"
    New-Item -ItemType Directory -Path $probeHome -Force | Out-Null
    $clock=[Diagnostics.Stopwatch]::StartNew()
    $app=Start-Process -WindowStyle Hidden -FilePath "$payload\Startup-Probe.exe" -ArgumentList '--probe',$id -PassThru
    try {
        if(!$app.WaitForExit(65000)){$app.Kill();$app.WaitForExit();throw 'Startup probe timed out'}
        $phase=Get-Content -LiteralPath "$probeHome\startup-phases.txt" -Raw
        [pscustomobject]@{exit=$app.ExitCode;elapsedMs=$clock.ElapsedMilliseconds;phases=$phase} |
            ConvertTo-Json | Set-Content -LiteralPath "$out\probe.json" -Encoding utf8
        if($app.ExitCode -ne 0 -or $phase -notmatch '(?m)^\d+\teditor-ready\r?$' -or $phase -notmatch ("(?m)^\d+\tdesktop-pid:$($app.Id)\r?$") -or $phase -notmatch '(?m)^\d+\toffline-page-loaded\r?$'){throw 'Current native process editor-ready handshake not verified'}
    } finally {$app.Dispose()}
} finally {$env:RIVERLINE_UPDATE_TEST_HOME=$prior}
Write-Output "Startup readiness and native cover render passed: $out"
