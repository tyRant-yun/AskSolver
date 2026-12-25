# Windows PowerShell 7. Compile real staging code with the fixture PUBLIC pin.
# No signing key, credentials or customer data is exposed to the guest.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$FixtureDirectory,
      [Parameter(Mandatory)][string]$ReleaseDirectory,
      [Parameter(Mandatory)][string]$EvidenceDirectory,
      [switch]$PrepareOnly)
$ErrorActionPreference='Stop'
$fixture=(Resolve-Path -LiteralPath $FixtureDirectory).Path
$releases=(Resolve-Path -LiteralPath $ReleaseDirectory).Path
$out=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($EvidenceDirectory)
if(Test-Path -LiteralPath $out){throw 'Use a new evidence directory; never reuse PASS files'}
$inputDir=Join-Path $out 'input'; $releaseDir=Join-Path $out 'baseline'; $results=Join-Path $out 'results'
$null=New-Item -ItemType Directory -Path $inputDir,$releaseDir,$results
$cfg=Get-Content -LiteralPath (Join-Path $fixture 'lifecycle.json') -Raw | ConvertFrom-Json
if($cfg.baseOfflineExe -cnotmatch '^AskSolver-[0-9]+\.[0-9]+\.[0-9]+-win-x64-offline\.exe$'){throw 'Unexpected old offline EXE fixture filename'}
Copy-Item -LiteralPath (Join-Path $releases $cfg.baseOfflineExe) -Destination $releaseDir
foreach($f in 'lifecycle.json','candidate.ticket','candidate.zip','sealed-test-launcher.exe'){
  Copy-Item -LiteralPath (Join-Path $fixture $f) -Destination $inputDir
}
if($cfg.formal){Copy-Item -LiteralPath (Join-Path $fixture 'candidate-standard.exe') -Destination $inputDir}
$delta=Test-Path -LiteralPath (Join-Path $fixture 'candidate.delta.ticket')
if($delta -ne (Test-Path -LiteralPath (Join-Path $fixture 'candidate.delta'))){throw 'Incomplete delta fixture'}
if($delta){foreach($f in 'candidate.delta.ticket','candidate.delta'){Copy-Item -LiteralPath (Join-Path $fixture $f) -Destination $inputDir}}
Copy-Item -LiteralPath "$PSScriptRoot\test-sealed-practice-guest.ps1" -Destination "$inputDir\guest.ps1"
Copy-Item -LiteralPath "$PSScriptRoot\test-sealed-practice-click.mjs" -Destination $inputDir
foreach($n in 'UpdateStore.cs','UpdateDelta.cs','test-sealed-practice-stage.cs'){Copy-Item -LiteralPath (Join-Path $PSScriptRoot $n) -Destination $inputDir}
foreach($n in 'old-pin.cs','embedded-pin.cs'){Copy-Item -LiteralPath (Join-Path $fixture $n) -Destination $inputDir}
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /codepage:65001 /target:exe /reference:System.Web.Extensions.dll "/out:$inputDir\stage.exe" "$inputDir\UpdateStore.cs" "$inputDir\UpdateDelta.cs" "$inputDir\old-pin.cs" "$inputDir\embedded-pin.cs" "$inputDir\test-sealed-practice-stage.cs"
if($LASTEXITCODE){throw 'Could not compile production stage against test public anchor'}
# Compute pins before boot for traceability; the native stage independently verifies the ticket.
$hashes=@(Get-ChildItem -LiteralPath $inputDir,$releaseDir -File | ForEach-Object {
 [pscustomobject]@{file=$_.Name; bytes=$_.Length; sha256=(Get-FileHash -LiteralPath $_.FullName).Hash.ToLowerInvariant()}
})
[IO.File]::WriteAllText((Join-Path $out 'host-files.json'),($hashes | ConvertTo-Json))
function Esc($v){[System.Security.SecurityElement]::Escape($v)}
$wsb=Join-Path $out 'verify.wsb'
[IO.File]::WriteAllText($wsb,('<Configuration><vGPU>Disable</vGPU><Networking>Disable</Networking><ClipboardRedirection>Disable</ClipboardRedirection><PrinterRedirection>Disable</PrinterRedirection><AudioInput>Disable</AudioInput><VideoInput>Disable</VideoInput><MemoryInMB>4096</MemoryInMB><MappedFolders>'+
  "<MappedFolder><HostFolder>$(Esc $releaseDir)</HostFolder><SandboxFolder>C:\Release</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder>"+
  "<MappedFolder><HostFolder>$(Esc $inputDir)</HostFolder><SandboxFolder>C:\Input</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder>"+
  "<MappedFolder><HostFolder>$(Esc $results)</HostFolder><SandboxFolder>C:\Results</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder>"+
  '</MappedFolders><LogonCommand><Command>powershell.exe -STA -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\Input\guest.ps1</Command></LogonCommand></Configuration>'))
if($PrepareOnly){Write-Output $wsb;return}
$null=Start-Process -FilePath "$env:WINDIR\System32\WindowsSandbox.exe" -ArgumentList ('"'+$wsb+'"') -WindowStyle Hidden
$until=(Get-Date).AddMinutes(12)
do {
 Start-Sleep -Seconds 2
 $status=Join-Path $results 'status.txt'
 if(Test-Path -LiteralPath $status){
   if((Get-Content -LiteralPath $status -Raw).Trim() -ne 'PASS'){throw "Native acceptance failed: $results\accept.log"}
   Write-Output "PASS: $results";return
 }
}while((Get-Date) -lt $until)
throw "Native acceptance timed out (NOT PASSED): $results\accept.log"
