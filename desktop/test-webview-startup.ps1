# Native policy regression tests compile the same file as the production host.
# Real SDK query is recorded but the policy cases do not depend on installed runtime.
param([Parameter(Mandatory=$true)][string]$WebViewFiles,[Parameter(Mandatory=$true)][string]$EvidenceDirectory)
$ErrorActionPreference='Stop'
$out=[IO.Path]::GetFullPath($EvidenceDirectory)
if(Test-Path -LiteralPath $out){throw 'Fresh evidence destination required'}
New-Item -ItemType Directory -Path $out | Out-Null
. (Join-Path $PSScriptRoot 'release-webview-test-sdk.ps1')
Copy-ReleaseWebViewTestSdk $WebViewFiles $out
$pin=Join-Path $out 'ProbePin.cs'
[IO.File]::WriteAllText($pin,'internal static class DesktopBuildPin { public const string SourceCommit="probe-only"; public const string ManifestSha256="probe-only"; }')
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /codepage:65001 /platform:x64 /target:exe /main:WebViewStartupTest "/out:$out\webview-startup.exe" "/reference:$out\Microsoft.Web.WebView2.Core.dll" "/reference:$out\Microsoft.Web.WebView2.WinForms.dll" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "$PSScriptRoot\StartupCover.cs" "$PSScriptRoot\IndependentCpuDesktop.cs" "$PSScriptRoot\test-webview-startup.cs" $pin
if($LASTEXITCODE){throw 'WebView2 startup tests failed to compile'}
& "$out\webview-startup.exe"
if($LASTEXITCODE){throw 'WebView2 startup tests failed'}
