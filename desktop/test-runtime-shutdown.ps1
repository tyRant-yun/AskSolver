# Offline native regression. Compile against a trusted existing Windows stage.
param([Parameter(Mandatory=$true)][string]$BaseStage)
$ErrorActionPreference='Stop'
$stage=(Resolve-Path -LiteralPath $BaseStage).Path
$exe=Join-Path ([IO.Path]::GetTempPath()) ('shutdown-'+[guid]::NewGuid().ToString('N')+'.exe')
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$inputs=@('/nologo','/codepage:65001','/platform:x64','/target:exe','/main:DesktopShutdownTest',"/out:$exe",
    '/define:RIVERLINE_PRODUCT,RIVERLINE_PARALLEL_CPU,RIVERLINE_COMPACT_TRIAL,RIVERLINE_UPDATES',
    '/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll',
    '/reference:System.IO.Compression.dll',"/reference:$stage\payload\Microsoft.Web.WebView2.Core.dll",
    "/reference:$stage\payload\Microsoft.Web.WebView2.WinForms.dll",
    "$stage\BuildPin.cs","$stage\ReleasePin.cs","$stage\standard-PayloadPin.cs",
    "$PSScriptRoot\StartupCover.cs","$PSScriptRoot\IndependentCpuDesktop.cs","$PSScriptRoot\IndependentCpuBootstrap.cs",
    "$PSScriptRoot\UpdateStore.cs","$PSScriptRoot\DesktopUpdates.cs","$PSScriptRoot\UpdateDelta.cs",
    "$PSScriptRoot\UpdateBootstrap.cs","$PSScriptRoot\test-runtime-shutdown.cs")
try {
    & $csc @inputs
    if($LASTEXITCODE){throw 'Desktop shutdown test compilation failed'}
    & $exe
    if($LASTEXITCODE){throw 'Desktop shutdown test failed'}
} finally {
    if(Test-Path -LiteralPath $exe){Remove-Item -LiteralPath $exe}
}
