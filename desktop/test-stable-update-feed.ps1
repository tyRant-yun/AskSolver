param([Parameter(Mandatory=$true)][string]$WebViewFiles)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot\..").Path
$out=Join-Path $root '.artifacts\release-metadata'
$null=New-Item -ItemType Directory -Force -Path $out
$dll=Join-Path $WebViewFiles 'Microsoft.Web.WebView2.Core.dll'
if((Get-FileHash -LiteralPath $dll).Hash -ne '43319ABB99F77A74CC7E05C987E8E3DC9029BFD95BB2BBB9EEF61C4976998313'){throw 'Unexpected pinned WebView2 SDK dependency'}
Copy-Item -LiteralPath $dll -Destination $out -Force
$pin=Join-Path $out 'TestPin.cs'
[IO.File]::WriteAllText($pin,'internal static class ReleasePin { internal const int Serial=0; internal const string Key="unused: feed metadata tests only"; }')
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /codepage:65001 /target:exe /main:UpdateChangelogTest /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll /reference:System.Drawing.dll "/reference:$out\Microsoft.Web.WebView2.Core.dll" "/out:$out\feed-qa.exe" "$PSScriptRoot\DesktopUpdates.cs" "$PSScriptRoot\UpdateStore.cs" "$PSScriptRoot\UpdateDelta.cs" "$PSScriptRoot\test-update-changelog.cs" $pin
if($LASTEXITCODE){throw 'Release metadata test did not compile'}
& "$out\feed-qa.exe"
if($LASTEXITCODE){throw 'Release metadata assertions failed'}
