$ErrorActionPreference='Stop'
if($env:USERNAME -ne 'WDAGUtilityAccount'){throw 'Run only inside the Windows Sandbox.'}
$src='C:\Release'; $inputRoot='C:\Input'; $out='C:\Results'
$homePath=Join-Path $env:LOCALAPPDATA 'Riverline\CpuS3Trial'
$mark=Join-Path $homePath 'last-start.txt'
$updateRoot=Join-Path $homePath 'updates-v1'; $statePath=Join-Path $updateRoot 'state.json'
function Log($s){Add-Content -LiteralPath "$out\accept.log" -Value (("UTC {0:o} " -f [DateTime]::UtcNow)+$s) -Encoding UTF8}
function Require($ok,$msg){if(!$ok){throw $msg}}
Log "isolated guest startup"
function Call-Product($tool,$argsMap=@{},$suffix='') {
 $hello=Invoke-RestMethod "$base/api/analysis$suffix/session" -TimeoutSec 10
 $inputMap=@{workspaceId=$hello.workspaceId;requestId=[guid]::NewGuid().ToString();expectedRevision=$hello.revision}
 foreach($k in $argsMap.Keys){$inputMap[$k]=$argsMap[$k]}
 $json=@{tool=$tool;input=$inputMap}|ConvertTo-Json -Depth 18 -Compress
 $result=Invoke-RestMethod "$base/api/analysis$suffix/call" -Method Post -Headers @{'X-Riverline-Session'=$hello.token} -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 25
 Require $result.ok "$tool : $($result.code) $($result.message)"
 return $result.data
}
function Read-OldStudy {
 $s=Call-Product 'real_study_get' @{studyId=$studyId}
 Require ($s.id -eq $studyId -and $s.version -eq 1 -and $s.input.draft.board -eq '9c 6s 2d') 'previous session study changed'
 $cat=(Invoke-RestMethod "$base/api/analysis/reference-catalog" -TimeoutSec 10).reference
 Require ($cat.url -match '^/solver/real\?reference=hu-v1&study=([a-z0-9-]+)$') 'starter missing'
 $r=Call-Product 'real_study_get' @{studyId=$Matches[1]} '/reference'
 Require ($r.input.view.solution.id -ceq $oldSolution) 'bundled old solved study identity changed'
 Log "old user study $studyId and solved reference $oldSolution readable"
}
function Open-App([string]$exe,[string]$commit){
 if(Test-Path -LiteralPath $mark){Remove-Item -LiteralPath $mark}
 $elapsed=[Diagnostics.Stopwatch]::StartNew()
 Log "cold-launch requested commit=$commit"
 $script:launcher=Start-Process -FilePath $exe -PassThru -WindowStyle Hidden
 $priorMark=""
 $until=(Get-Date).AddSeconds(250)
 do{
  Start-Sleep -Milliseconds 350
  if(Test-Path -LiteralPath $mark){
   $line=Get-Content -LiteralPath $mark -Raw
   if ($line.Trim() -ne $priorMark) {
      $priorMark=$line.Trim(); Log ("startup milestone at "+$elapsed.ElapsedMilliseconds+" ms: "+$priorMark)
   }
   if($line -match 'offline-page-loaded:(http://127\.0\.0\.1:[0-9]+)/solver/real'){
    $script:base=$Matches[1]
    $build=Invoke-RestMethod "$base/build.json" -TimeoutSec 5
    Require ($build.productCommit -eq $commit -and !$build.dirty) "unexpected installed source: $($build.productCommit)"
    $script:desk=Get-Process 'AskSolver-Workbench','Riverline-CPU-Workbench' -ErrorAction SilentlyContinue|Where-Object MainWindowTitle -eq 'AskSolver'|Select-Object -First 1
    Require ($null -ne $desk) 'desktop window not found'
    $script:folder=Split-Path $desk.Path
    Log "native launcher started $($build.productCommit) payload=$([IO.Path]::GetFileName($folder))"
    return
   }
   if($line -match 'startup-failed:'){throw "startup failed $line"}
  }
  if($launcher.HasExited){throw "launcher exited $($launcher.ExitCode)"}
 }while((Get-Date)-lt$until)
 $seen=(Get-Process -Name 'AskSolver-Workbench','Riverline-CPU-Workbench','msedgewebview2' -ErrorAction SilentlyContinue|Select-Object -Expand ProcessName -Unique) -join ','
 throw "desktop startup timeout; last marker=$priorMark; running=$seen"
}
function Close-App{
 Require ($desk.CloseMainWindow()) "native close was not accepted"
 Require ($launcher.WaitForExit(18000)) 'desktop did not close normally'
 Require ($launcher.ExitCode -eq 0) "launcher returned $($launcher.ExitCode)"
 Log "normal close (exit=0)"
}
function Assert-Inventory([string]$folder) {
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $zip=[IO.Compression.ZipFile]::OpenRead("$inputRoot\candidate.zip"); $set=New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
 $count=0; try {
  $sha=[Security.Cryptography.SHA256]::Create()
  foreach($e in $zip.Entries){
   if(!$e.Name){continue}
   $f=[IO.Path]::GetFullPath((Join-Path $folder $e.FullName))
   Require ($f.StartsWith($folder+'\',[StringComparison]::OrdinalIgnoreCase)) 'unexpected zip entry'
   [void]$set.Add($f)
   Require (Test-Path -LiteralPath $f -PathType Leaf) "missing file $($e.FullName)"
   $stream=$e.Open(); try {$want=[BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose()}
   Require ((Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash -eq $want) "modified $($e.FullName)"
   $count++
  }
  $extra=@(Get-ChildItem -LiteralPath $folder -File -Recurse -Force|Where-Object {!$set.Contains($_.FullName)})
  Require ($extra.Count -eq 0) "unexpected file count $($extra.Count): $($extra.Name)"
  Log "payload inventory exact: files=$count extras=0 changed=0"
 }finally{$zip.Dispose()}
}
function Assert-Active {
 $st=Get-Content -LiteralPath $statePath -Raw|ConvertFrom-Json
 Require ($st.Highest -eq $targetSerial -and $st.Active -ceq $wire -and !$st.Pending -and !$st.Recovered -and !$st.Rollback) 'unexpected active state / recovery occurred'
 Log "signed candidate active: serial $targetSerial, no rollback or recovery"
}
try{
 $case=Get-Content -LiteralPath "$inputRoot\lifecycle.json" -Raw|ConvertFrom-Json
 Require ($case.baseCommit -cmatch '^[0-9a-f]{40}$' -and $case.targetCommit -cmatch '^[0-9a-f]{40}$' -and $case.baseCommit -ne $case.targetCommit) 'bad fixture commits'
 Require ($case.baseOfflineExe -cmatch '^AskSolver-[0-9]+\.[0-9]+\.[0-9]+-win-x64-offline\.exe$') 'bad fixture source'
 $baseTag=$case.baseCommit; $candidate=$case.targetCommit
 $script:targetSerial=$case.targetSerial
 Require ([int]$targetSerial -gt 0) 'bad fixture serial'
 Open-App (Join-Path $src $case.baseOfflineExe) $baseTag
 $record=Call-Product 'real_study_save' @{name='sealed-lifecycle';input=@{draft=@{board='9c 6s 2d'}}}
 $studyId=$record.id
 Require ($studyId -and $record.version -eq 1) 'could not save old user study'
 $cat=(Invoke-RestMethod "$base/api/analysis/reference-catalog" -TimeoutSec 10).reference
 Require ($cat.url -match '^/solver/real\?reference=hu-v1&study=([a-z0-9-]+)$') 'starter absent on baseline'
 $original=Call-Product 'real_study_get' @{studyId=$Matches[1]} '/reference'
 $oldSolution=$original.input.view.solution.id
 Require ([bool]$oldSolution) 'baseline reference has no solution'
 Close-App
 if(Test-Path "$inputRoot\candidate.delta.ticket") {
   Open-App "$inputRoot\sealed-test-launcher.exe" $baseTag
   Read-OldStudy; Close-App
 }
 $wire=[IO.File]::ReadAllText("$inputRoot\candidate.ticket")
 $parts=$wire.Split([char]10); $digest=$parts[4]
 Require ((Get-FileHash "$inputRoot\candidate.zip" -Algorithm SHA256).Hash.ToLowerInvariant() -eq $digest) 'test signed payload digest mismatch'
 & "$inputRoot\stage.exe"
 Require ($LASTEXITCODE -eq 0) 'production update staging failed'
 $staged=Get-Content -LiteralPath $statePath -Raw|ConvertFrom-Json
 Require ($staged.Pending -ceq $wire -and $staged.Highest -eq $targetSerial) 'staging did not persist signed pending ticket'
 $transport=if(Test-Path "$inputRoot\candidate.delta.ticket"){'delta'}else{'full'}
 Log "production $transport UpdateStage.Apply authenticated and staged via offline fixture transport"
 Open-App "$inputRoot\sealed-test-launcher.exe" $candidate
 Assert-Active; Assert-Inventory $folder
 Read-OldStudy
 $hand=Call-Product 'game_create' @{players=2;botId='baseline-heuristic/1';positionMode='fixed';fixedPosition=0}
 Require ([bool]$hand.id -and !$hand.complete) 'practice hand not actionable'
 $lines=& "$folder\node.exe" "$inputRoot\test-sealed-practice-click.mjs" $base $hand.id $out
 Require ($LASTEXITCODE -eq 0) 'real rendered Practice click/settlement failed'
 foreach($line in $lines){Log $line}
 $settled=Call-Product 'game_get' @{handId=$hand.id}
 Require ($settled.id -eq $hand.id -and $settled.complete) 'practice action did not settle'
 Log 'real product Practice creation, human fold and settlement'
 $firstFolder=$folder
 Close-App; Assert-Inventory $firstFolder; Assert-Active
 foreach($i in 1,2){
   Open-App "$inputRoot\sealed-test-launcher.exe" $candidate
   Require ($folder -eq $firstFolder) 'original launcher selected another version'
   Assert-Inventory $folder; Assert-Active; Read-OldStudy
   Close-App; Assert-Inventory $firstFolder; Assert-Active
   Log "cold restart $i complete"
 }
 Set-Content -LiteralPath "$out\status.txt" -Value 'PASS'
}catch{Log ("FAIL "+$_+" at "+$_.ScriptStackTrace);Set-Content -LiteralPath "$out\status.txt" -Value 'FAIL'}
