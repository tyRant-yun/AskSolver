# Run only with official release channel public key and exact internally signed candidate.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$PublicPem,[Parameter(Mandatory)][int]$Sequence,[Parameter(Mandatory)][string]$Assets,[Parameter(Mandatory)][string]$Tag,[Parameter(Mandatory)][string]$PreviousReleaseDir,[Parameter(Mandatory)][string]$PreviousTag,[Parameter(Mandatory)][string]$History,[Parameter(Mandatory)][string]$StandardExe,[Parameter(Mandatory)][string]$EvidenceDirectory,[Parameter(Mandatory)][string]$WebViewFiles)
$ErrorActionPreference='Stop'
Set-Location (Resolve-Path "$PSScriptRoot/..")
if(Get-Process WindowsSandboxClient -ErrorAction SilentlyContinue){throw 'Close any existing Windows Sandbox before starting isolated release verification'}
# A new guest prerequisite proof is separate from the signed lifecycle evidence.
& (Join-Path $PSScriptRoot 'test-release-environment.ps1') -WebViewFiles $WebViewFiles -EvidenceDirectory ($EvidenceDirectory+'-environment')
$gate=Join-Path $PSScriptRoot 'release-lifecycle-evidence.mjs'
$opts=@($PublicPem,$Sequence,$Assets,$Tag,$PreviousReleaseDir,$PreviousTag,$History,$StandardExe,$EvidenceDirectory)
node $gate prepare @opts
if($LASTEXITCODE){throw 'Exact candidate and old release could not be established'}
foreach($mode in 'full','delta'){
 $fixture=Join-Path $EvidenceDirectory "fixture-$mode"
 if(Test-Path -LiteralPath $fixture){
  & "$PSScriptRoot\test-sealed-practice.ps1" -FixtureDirectory $fixture -ReleaseDirectory $PreviousReleaseDir -EvidenceDirectory (Join-Path $EvidenceDirectory $mode)
  if($LASTEXITCODE){throw "Lifecycle $mode not passed"}
  # The guest runs no solver; close separate Sandbox before starting a second case.
  if($mode -eq 'full' -and (Test-Path (Join-Path $EvidenceDirectory 'fixture-delta'))){
    $until=(Get-Date).AddSeconds(90);do{ Start-Sleep -Seconds 2; $vm=Get-Process WindowsSandboxClient -ErrorAction SilentlyContinue }while($vm -and (Get-Date)-lt$until)
    if($vm){throw 'Full-path Sandbox did not shut down; restart acceptance in new evidence directory after closing it'}
  }
 }
}
node $gate seal @opts
if($LASTEXITCODE){throw 'After-use lifecycle proof rejected'}
