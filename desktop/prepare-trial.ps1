param([Parameter(Mandatory=$true)][string]$Stage,[Parameter(Mandatory=$true)][string]$Compact,[switch]$UpdateCode,[string]$ResidentSolverSource)
$ErrorActionPreference='Stop'
$project=(Resolve-Path "$PSScriptRoot/..").Path
Set-Location $project
$payload=Join-Path $Stage payload
if($UpdateCode -and ($ResidentSolverSource -or (Test-Path "$payload/gpu"))){
  throw 'Use a fresh stage for a pinned GPU trial'
}
$native=Join-Path $payload native
$legacy=(Get-Content components.lock.json -Raw|ConvertFrom-Json).components.solver.commit
function Get-AssetProof($f) { @{bytes=(Get-Item -LiteralPath $f).Length;sha256=(Get-FileHash -LiteralPath $f).Hash.ToLowerInvariant()} }
function Write-TrialJson($file,$object) { [IO.File]::WriteAllText($file,($object|ConvertTo-Json -Depth 10 -Compress),[Text.UTF8Encoding]::new($false)) }
# Reusing an earlier compact bundle would silently reintroduce the old Full reader.
$expectedStudy=(Get-Content -Raw -LiteralPath (Join-Path $project "contracts/solver/resident-worker.json")|ConvertFrom-Json).mainlineWorkerSource
$expectedCpu=(Get-Content -Raw -LiteralPath (Join-Path $project "contracts/solver/compact-worker.json")|ConvertFrom-Json).sourceCommit
$readerRoot=if($UpdateCode){Join-Path $payload compact}else{$Compact}
$readerManifest=Get-Content -Raw -LiteralPath (Join-Path $readerRoot manifest.json)|ConvertFrom-Json
if($readerManifest.studySourceCommit -ne $expectedStudy -or $readerManifest.sourceCommit -ne $expectedCpu){
  throw "Compact bundle source mismatch; restage desktop/stage-compact-trial.ps1 before packaging."
}
# Core pins do not include the Product-owned Python adapter. An old compact
# payload can otherwise ship a river-only worker behind a multistreet UI.
$lockEntry=@($readerManifest.files | Where-Object { $_.path -ceq 'solver/research_lock.py' })
$sourceLock=Get-AssetProof (Join-Path $PSScriptRoot 'research_lock.py')
$bundledLock=Get-AssetProof (Join-Path $readerRoot 'solver/research_lock.py')
if($lockEntry.Count -ne 1 -or $lockEntry[0].sha256 -cne $sourceLock.sha256 -or
   $bundledLock.sha256 -cne $sourceLock.sha256 -or $lockEntry[0].bytes -ne $sourceLock.bytes){
  throw "Compact Node Lock adapter mismatch; restage desktop/stage-compact-trial.ps1 before packaging."
}
if(!$UpdateCode){
  if(Test-Path -LiteralPath $payload){throw 'Use fresh staging'}
  New-Item -ItemType Directory -Path $native|Out-Null
  $env:CARGO_TARGET_DIR=Join-Path $Stage 'cpu-target'
  $env:RUSTFLAGS='-C target-feature=+crt-static'
  if(!(Test-Path "$Stage/cpu-target/release/query-session.exe")){
    npm run solver:build
    if($LASTEXITCODE){throw 'Legacy build failed'}
  }
  Copy-Item -LiteralPath $Compact -Destination "$payload/compact" -Recurse
  $node=(Get-Command node).Source
  Copy-Item $node "$payload/node.exe"
  Copy-Item (Join-Path (Split-Path $node) 'LICENSE') "$payload/NODE-LICENSE.txt"
  $files=@{}
  foreach($f in 'query-session.exe','riverline-solver.exe'){
    Copy-Item "$Stage/cpu-target/release/$f" "$native/$f"
    $files[$f]=Get-AssetProof "$native/$f"
  }
  $archive='postflop-source.zip'
  git archive --format=zip "--output=$native/$archive" HEAD -- engines/postflop components.lock.json scripts/solver-tool.mjs
  if($LASTEXITCODE){throw 'Missing sources'}
  Write-TrialJson "$native/solver-manifest.json" @{schema='riverline-solver-distribution/1';target='x86_64-pc-windows-msvc';cpuOnly=$true;solverCommit=$legacy;upstreamCommit='9d1509fe5077d019825f833eed04b16d342dfda1';engineProtocol='riverline-engine/1';queryProtocol='riverline-query/1';files=$files;correspondingSource=((Get-AssetProof "$native/$archive")+@{file=$archive})}
  node --import tsx desktop/build-starter-reference.mjs $native "$payload/starter"
  if($LASTEXITCODE){throw 'Starter failed'}
  New-Item -ItemType Directory -Path "$Stage/accept"|Out-Null
  Write-TrialJson "$Stage/accept/config.json" @{schema='riverline-parallel-launch/1';profile='cpu-desktop';installRoot=$native;pin=@{sourceCommit=$legacy;manifestSha256=(Get-AssetProof "$native/solver-manifest.json").sha256}}
}
Copy-Item desktop/compact-entry.py "$payload/compact-entry.py" -Force
$env:RIVERLINE_TRIAL_PIN=@{pin=(Get-AssetProof "$payload/compact/manifest.json").sha256;adapter=(Get-AssetProof "$payload/compact-entry.py").sha256}|ConvertTo-Json -Compress
$env:VITE_COMPACT_TRIAL='1'
if($UpdateCode){
 foreach($name in 'JAVASCRIPT-NOTICES.txt','javascript-components.json','LICENSE','LICENSE-SCOPE.md','CORRESPONDING-SOURCE.md'){
   if(Test-Path -LiteralPath "$payload/$name"){Remove-Item -LiteralPath "$payload/$name"}
 }
}
$extra=@()
if($ResidentSolverSource){
  $extra=@('--resident-source',(Resolve-Path -LiteralPath $ResidentSolverSource).Path)
}
node desktop/build-cpu-assets.mjs $payload --original-product @extra
if($LASTEXITCODE){throw 'Bundle failed'}
# Fresh build inventory for the Policy launch. This records bytes, never user acceptance.
if(!$UpdateCode){
 $inventory=@{}
 foreach($f in Get-ChildItem -LiteralPath $payload -Recurse -Force -File){
  $name=[IO.Path]::GetRelativePath($payload,$f.FullName).Replace('\','/')
  $inventory[$name]=(Get-FileHash -LiteralPath $f.FullName).Hash.ToLowerInvariant()
 }
 Write-TrialJson "$Stage/policy-files.json" $inventory
}
