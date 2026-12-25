# Run before expensive release work. This independent preflight cannot certify Product behavior.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$WebViewFiles,[Parameter(Mandatory)][string]$EvidenceDirectory)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'release-environment-result.ps1')
$out=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($EvidenceDirectory)
if(Test-Path -LiteralPath $out){throw 'Use a new environment evidence directory'}
$null=New-Item -ItemType Directory -Path $out
$state='UNKNOWN_ENVIRONMENT'
$diagnostic=''
try{
 if(!$IsWindows){throw 'A Windows x64 release/Sandbox host is required; cloud source tests are not a native probe'}
 if(Get-Process WindowsSandboxClient -ErrorAction SilentlyContinue){throw 'Close existing Sandbox; preflight will not disturb another guest'}
 $hostexe=Join-Path $env:WINDIR 'System32\WindowsSandbox.exe'
 $csc=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
 if(!(Test-Path $hostexe) -or !(Test-Path $csc)){throw 'Windows Sandbox or x64 .NET Framework compiler unavailable'}
 $inputDir=(New-Item -ItemType Directory -Path (Join-Path $out 'input')).FullName
 $results=(New-Item -ItemType Directory -Path (Join-Path $out 'results')).FullName
 . (Join-Path $PSScriptRoot 'release-webview-test-sdk.ps1')
 Copy-ReleaseWebViewTestSdk $WebViewFiles $inputDir
 & $csc /nologo /codepage:65001 /target:winexe /platform:x64 /reference:System.Windows.Forms.dll "/reference:$inputDir\Microsoft.Web.WebView2.Core.dll" "/reference:$inputDir\Microsoft.Web.WebView2.WinForms.dll" "/out:$inputDir\probe.exe" (Join-Path $PSScriptRoot 'release-environment-probe.cs')
 if($LASTEXITCODE){throw 'Independent prerequisite probe failed to compile'}
 Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'test-release-environment-guest.ps1') -Destination (Join-Path $inputDir 'guest.ps1')
 $hashes=@(Get-ChildItem -LiteralPath $inputDir -File|ForEach-Object {@{name=$_.Name;sha256=(Get-FileHash -LiteralPath $_.FullName).Hash.ToLowerInvariant()}})
 [IO.File]::WriteAllText((Join-Path $out 'inputs.json'),($hashes|ConvertTo-Json))
 function Esc($v){[System.Security.SecurityElement]::Escape($v)}
 $wsb=Join-Path $out 'probe.wsb'
 [IO.File]::WriteAllText($wsb,('<Configuration><vGPU>Disable</vGPU><Networking>Disable</Networking><ClipboardRedirection>Disable</ClipboardRedirection><PrinterRedirection>Disable</PrinterRedirection><AudioInput>Disable</AudioInput><VideoInput>Disable</VideoInput><MemoryInMB>4096</MemoryInMB><MappedFolders>'+
 "<MappedFolder><HostFolder>$(Esc $inputDir)</HostFolder><SandboxFolder>C:\Input</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder>"+
 "<MappedFolder><HostFolder>$(Esc $results)</HostFolder><SandboxFolder>C:\Results</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder>"+
 '</MappedFolders><LogonCommand><Command>powershell.exe -STA -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\Input\guest.ps1</Command></LogonCommand></Configuration>'))
 $null=Start-Process -FilePath $hostexe -ArgumentList ('"'+$wsb+'"') -WindowStyle Hidden
 $until=(Get-Date).AddMinutes(3)
 $guestFile=Join-Path $results 'guest.json'
 do{Start-Sleep -Seconds 2}while(!(Test-Path -LiteralPath $guestFile) -and (Get-Date)-lt$until)
 if(!(Test-Path -LiteralPath $guestFile)){throw 'No prerequisite observation from Sandbox; check guest startup manually'}
 $guest=Get-Content -LiteralPath $guestFile -Raw | ConvertFrom-Json
 $state=if($guest.guest -ceq 'WDAGUtilityAccount'){Get-ReleaseEnvironmentResult $guest.exitCode $guest.trace}else{'UNKNOWN_ENVIRONMENT'}
 $diagnostic=$guest.diagnostic
 $until=(Get-Date).AddSeconds(45)
 do{Start-Sleep -Seconds 2;$vm=Get-Process WindowsSandboxClient -ErrorAction SilentlyContinue}while($vm -and (Get-Date)-lt$until)
 if($vm){$state='UNKNOWN_ENVIRONMENT';$diagnostic='Probe guest did not close; close manually before retrying'}
}catch{$state='UNKNOWN_ENVIRONMENT';$diagnostic=$_.ToString()}
finally{
 $receipt=[ordered]@{schema='asksolver-release-environment/1';state=$state;observedUtc=[DateTime]::UtcNow.ToString('o');scope='fresh-sandbox-default-webview2';sdkInputs=if($hashes){$hashes}else{@()};guest=if($guest){$guest}else{$null};diagnostic=$diagnostic;installVerified=$false;productVerified=$false}
 [IO.File]::WriteAllText((Join-Path $out 'environment.json'),($receipt|ConvertTo-Json -Depth 8))
}
Write-Output ([ordered]@{state=$state;receipt=(Join-Path $out "environment.json");diagnostic=$diagnostic}|ConvertTo-Json -Compress)
if($state -cne 'READY_EXISTING_RUNTIME'){throw "$state : see $out/environment.json; not a product assertion failure; do not run heavy release steps"}
