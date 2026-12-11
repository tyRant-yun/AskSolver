param([Parameter(Mandatory=$true)][string]$StageRoot,[int]$MemoryMiB=2048)
$ErrorActionPreference='Stop'
$stage=(Resolve-Path -LiteralPath $StageRoot).Path
$pre=Get-Content -LiteralPath (Join-Path $stage 'build-provenance.json') -Raw|ConvertFrom-Json
if($pre.mode -ne 'original-hu'){throw 'not an original product build'}
$exe=Join-Path $stage 'Riverline-Win64-ReleaseCandidate.exe'
if((Get-FileHash -LiteralPath $exe).Hash.ToLower() -ne $pre.candidateSha256){throw 'candidate digest differs'}
if(Get-Process -Name WindowsSandbox -ErrorAction SilentlyContinue){throw 'Another sandbox is already running; do not duplicate'}
$root=Join-Path $env:TEMP ('riverline-original-offline-'+[guid]::NewGuid().ToString().Substring(0,8))
$in=Join-Path $root 'input'; $out=Join-Path $root 'output'
New-Item -ItemType Directory -Path $in,$out -Force|Out-Null
Copy-Item -LiteralPath $exe,(Join-Path $stage 'build-provenance.json') -Destination $in
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'verify-original-product-sandbox.ps1') -Destination (Join-Path $in 'guest.ps1')
$wsb=Join-Path $root 'run.wsb'
@"
<Configuration><vGPU>Disable</vGPU><Networking>Disable</Networking><ClipboardRedirection>Disable</ClipboardRedirection><PrinterRedirection>Disable</PrinterRedirection><AudioInput>Disable</AudioInput><VideoInput>Disable</VideoInput><MemoryInMB>$MemoryMiB</MemoryInMB><MappedFolders><MappedFolder><HostFolder>$in</HostFolder><SandboxFolder>C:\Riverline-Input</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder><MappedFolder><HostFolder>$out</HostFolder><SandboxFolder>C:\Riverline-Results</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder></MappedFolders><LogonCommand><Command>powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\Riverline-Input\guest.ps1</Command></LogonCommand></Configuration>
"@ | Set-Content -LiteralPath $wsb -Encoding utf8
$p=Start-Process -FilePath 'C:\Windows\System32\WindowsSandbox.exe' -ArgumentList ('"'+$wsb+'"') -PassThru -WindowStyle Hidden
[pscustomobject]@{root=$root;process=$p.Id;sha256=$pre.candidateSha256;memoryMiB=$MemoryMiB}|ConvertTo-Json
