# A deterministic dispatcher test plus optional real WebView2 clicks. No solver,
# paid API or OS browser is launched by this harness.
param([Parameter(Mandatory=$true)][string]$WebViewFiles,[switch]$Click)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot\..").Path
Set-Location $root
$out=Join-Path $root '.artifacts/native-site/probe'
$null=New-Item -Type Directory -Force -Path $out
$files=@{
 'Microsoft.Web.WebView2.Core.dll'='43319ABB99F77A74CC7E05C987E8E3DC9029BFD95BB2BBB9EEF61C4976998313'
 'Microsoft.Web.WebView2.WinForms.dll'='AD7FA76950F997368C17E8CC83CBAA2E75F8F9B4E66AD793CED7DB82CB66CAEC'
 'WebView2Loader.dll'='37996D81F0F3A13E93549F74F722FCE25D70B00E93E4A470C34B75D7231BFD1D'
}
foreach($name in $files.Keys) {
  $source=Join-Path $WebViewFiles $name
  if((Get-FileHash -LiteralPath $source).Hash -ne $files[$name]) {throw "Unexpected WebView2 SDK dependency $name"}
  if([IO.Path]::GetFullPath($source) -ne [IO.Path]::GetFullPath((Join-Path $out $name))) {Copy-Item -LiteralPath $source -Destination (Join-Path $out $name) -Force}
}
# The probe invokes AttachOfficialSite on the actual WebView2. No worker is launched;
# DesktopBuildPin is referenced only by the unrelated worker-start path.
$pin=Join-Path $out 'ProbePin.cs'
[IO.File]::WriteAllText($pin,'internal static class DesktopBuildPin { public const string SourceCommit="probe-only"; public const string ManifestSha256="probe-only"; }')
$csc="$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
$args0=@('/nologo','/codepage:65001','/platform:x64','/reference:System.Windows.Forms.dll','/reference:System.Web.Extensions.dll','/reference:System.Drawing.dll',
 "/reference:$out\Microsoft.Web.WebView2.Core.dll","/reference:$out\Microsoft.Web.WebView2.WinForms.dll")
& $csc @args0 /target:exe /main:OfficialSiteTest "/out:$out\dispatcher.exe" "$PSScriptRoot\StartupCover.cs" "$PSScriptRoot\IndependentCpuDesktop.cs" $pin "$PSScriptRoot\test-official-site.cs"
if($LASTEXITCODE){throw 'Dispatcher compilation failed'}
& "$out\dispatcher.exe"
if($LASTEXITCODE){throw 'Native dispatcher rejected its test vectors'}
if($Click) {
  & $csc @args0 /target:winexe /main:OfficialSiteNativeProbe "/out:$out\native-probe.exe" "$PSScriptRoot\StartupCover.cs" "$PSScriptRoot\IndependentCpuDesktop.cs" $pin "$PSScriptRoot\test-official-site-native.cs"
  if($LASTEXITCODE){throw 'WebView2 probe compilation failed'}
  node --import tsx scripts/smoke-official-site-native.mjs
  if($LASTEXITCODE){throw 'Native handoff failed'}
}
