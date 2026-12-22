param()
$ErrorActionPreference='Stop'
$in='C:\Riverline-Input'
$out='C:\Riverline-Results'
$exe=Join-Path $in 'Riverline-Win64-ReleaseCandidate.exe'
$profileRoot=Join-Path $env:LOCALAPPDATA 'Riverline\OriginalWorkbench'
$mark=Join-Path $profileRoot 'last-start.txt'
$proof=Join-Path $out 'progress.log'
$bootstrap=$null
function Log($text){Add-Content -LiteralPath $proof -Encoding utf8 -Value ("{0} {1}" -f [DateTime]::UtcNow.ToString('o'),$text)}
function Require($ok,$message){if(!$ok){throw $message}}
function Start-Workbench {
  $script:bootstrap=Start-Process -FilePath $exe -PassThru -WindowStyle Hidden
  $until=(Get-Date).AddSeconds(160)
  do {
    $diagnostic=if(Test-Path -LiteralPath $mark){Get-Content -LiteralPath $mark -Raw}else{''}
    if($diagnostic -match '^offline-page-loaded:(http://127\.0\.0\.1:[0-9]+)/solver/real(?:\?.*)?$'){
      $script:base=$Matches[1]
      $hello=Invoke-RestMethod -Uri "$base/api/analysis/session" -TimeoutSec 4
      Require ($hello.workspaceId -eq 'independent-original-hu-cpu-desktop') 'wrong workspace or QA route'
      Log 'packaged WebView2 navigated to /solver/real'
      return
    }
    if($diagnostic.StartsWith("startup-failed:")){throw $diagnostic}
    if($bootstrap.HasExited){throw 'block: executable quit before product was rendered'}
    Start-Sleep -Milliseconds 350
  }while((Get-Date) -lt $until)
  throw "timed out waiting for packaged workbench: $diagnostic"
}
function Stop-Workbench {
  $shell=Get-Process Riverline-CPU-Workbench -ErrorAction SilentlyContinue
  if(!$shell){throw 'expected real desktop child'}
  if(@($shell).Count -ne 1){throw 'unexpected duplicate desktop process'}
  Require ($shell.CloseMainWindow()) 'could not close the packaged window'
  Require ($bootstrap.WaitForExit(22000)) 'desktop did not exit cleanly'
  Require ($bootstrap.ExitCode -eq 0) 'desktop shutdown reported failure'
  $script:bootstrap=$null
  if(Test-Path -LiteralPath $mark){Remove-Item -LiteralPath $mark}
  Log 'packaged app closed cleanly'
}
function Call($tool,$body=@{}) {
  $hello=Invoke-RestMethod -Uri "$base/api/analysis/session" -TimeoutSec 8
  $bodyArgs=@{workspaceId=$hello.workspaceId;expectedRevision=$hello.revision;requestId=[guid]::NewGuid().ToString()}
  foreach($k in $body.Keys){$bodyArgs[$k]=$body[$k]}
  $payload=@{tool=$tool;input=$bodyArgs}|ConvertTo-Json -Depth 24 -Compress
  $r=Invoke-RestMethod -Uri "$base/api/analysis/call" -Method Post -ContentType 'application/json' -Headers @{
    'x-riverline-session'=$hello.token
  } -Body ([Text.Encoding]::UTF8.GetBytes($payload)) -TimeoutSec 12
  if(!$r.ok){throw "$tool failed: $($r.code) $($r.message)"}
  return $r.data
}
function Await-Job($id) {
  $until=(Get-Date).AddSeconds(95)
  do {
    $j=Call 'real_analysis_get' @{jobId=$id}
    if($j.status -in @('completed','failed','cancelled','interrupted')){return $j}
    Start-Sleep -Milliseconds 120
  }while((Get-Date) -lt $until)
  throw 'solver did not reach a terminal state'
}
function Street($bet='', $raise='') { @{bet=$bet;raise=$raise} }
function Action($i) { @{kind='action';index=$i} }
function Deal($c) { @{kind='deal';card=$c} }
try{
  Require (Test-Path -LiteralPath $exe -PathType Leaf) 'exact candidate executable missing'
  $expected=Get-Content -LiteralPath (Join-Path $in 'build-provenance.json') -Raw | ConvertFrom-Json
  Require (((Get-FileHash -LiteralPath $exe).Hash).ToLower() -eq $expected.candidateSha256) 'package hash differs from the reviewed build'
  Log "guest Windows $([Environment]::OSVersion.Version); package hash verified"
  Start-Workbench
  $installed=Join-Path $profileRoot 'versions'
  $copies=Get-ChildItem -Path $installed -Filter '*solver*.exe' -Recurse
  if($expected.cpuBackend -eq 'parallel-postflop'){
    $engine=Get-ChildItem -Path $installed -Filter 'riverline-solver.exe' -Recurse
    $query=Get-ChildItem -Path $installed -Filter 'query-session.exe' -Recurse
    Require (@($query).Count -eq 1 -and (Get-FileHash -LiteralPath $query.FullName).Hash.ToLowerInvariant() -eq $expected.querySha256) 'wrong packaged query reader'
  }else{
    Require (@($copies).Count -eq 0) 'unexpected legacy solver executable name'
    $engine=Get-ChildItem -Path $installed -Filter 'riverline-independent.exe' -Recurse
  }
  Require (@($engine).Count -eq 1) 'expected exactly one native solver'
  Require (((Get-FileHash -LiteralPath $engine.FullName).Hash).ToLower() -eq $expected.nativeSha256) 'installed native hash differs'
  $receipt=Get-ChildItem -LiteralPath $installed -Filter 'product-build.json' -Recurse
  Require (@($receipt).Count -eq 1) 'missing unique product source pin'
  $pin=Get-Content -LiteralPath $receipt.FullName -Raw | ConvertFrom-Json
  Require (($pin.productCommit -eq $expected.source) -and ($pin.productSrcTree -eq $expected.productSrcTree)) 'packaged product source differs'
  $seed=Get-ChildItem -LiteralPath $installed -Filter 'starter-files.json' -Recurse
  Require (@($seed).Count -eq 1) 'missing starter manifest'
  Require (((Get-FileHash -LiteralPath $seed.FullName).Hash).ToLower() -eq $expected.starterManifestSha256) 'starter manifest differs'
  $catalog=(Invoke-RestMethod -Uri "$base/api/analysis/reference-catalog" -TimeoutSec 20).reference
  Require ($catalog.url -match '^/solver/real\?reference=hu-v1&study=([a-z0-9-]+)$') 'starter does not appear in study library'
  $sampleStudy=$Matches[1]
  $refSession=Invoke-RestMethod -Uri "$base/api/analysis/reference/session" -TimeoutSec 8
  $refArgs=@{workspaceId=$refSession.workspaceId;expectedRevision=$refSession.revision;requestId=[guid]::NewGuid().ToString();studyId=$sampleStudy}
  $request=@{tool='real_study_get';input=$refArgs}|ConvertTo-Json -Depth 10 -Compress
  $sample=Invoke-RestMethod -Uri "$base/api/analysis/reference/call" -Method Post -ContentType 'application/json' -Headers @{'x-riverline-session'=$refSession.token} -Body $request -TimeoutSec 8
  Require ($sample.ok -and $sample.data.input.view.solution.id) 'starter artifact cannot be read'
  $ranges=Invoke-WebRequest -Uri "$base/quick-start/basic-ranges.txt" -UseBasicParsing -TimeoutSec 8
  $guide=Invoke-WebRequest -Uri "$base/quick-start/index.html" -UseBasicParsing -TimeoutSec 8
  Require (($ranges.Content -match 'AcAd:100') -and ($guide.StatusCode -eq 200)) 'offline onboarding data missing'
  Log 'packaged starter study and guides load without network'
  $c=Call 'real_case_create' @{name='Offline original HU';board=@('2c','3d','7h');pot=200;stack=300;betPercent='50';
    turn=@{kind='hu-general-postflop/8';streetMenus=@{flop=@((Street '50%'),(Street '' $(if($expected.cpuBackend -eq 'parallel-postflop'){'50%'}else{'@1:50%'})));turn=@((Street '25%'),(Street));river=@((Street '25%'),(Street))}};
    ranges=@(@{AcAd=10000;QcQd=5000;'9c9d'=4000;'8h8s'=9000},@{KcKd=10000;AcKs=2500;JcJd=5000;'6h6s'=6000})}
  $s=Call 'real_spec_create' @{caseId=$c.ref.id;targetNashConvPotFraction=0.002;maxSeconds=90}
  $expectedModel=if($expected.cpuBackend -eq 'parallel-postflop'){$expected.upstreamCommit}else{$expected.nativeCommit}
  Require ($s.engineCommit -eq $expectedModel) 'frozen job not bound to release native source'
  $pre=Call 'real_preflight' @{specId=$s.ref.id}
  Require ($pre.supported) "preflight rejected: $($pre.reason)"
  $j=Call 'real_analysis_start' @{specId=$s.ref.id}
  $done=Await-Job $j.ref.id
  Require ($done.status -eq 'completed') "native solve failed: $($done.error)"
  Require (($done.binaryHash -eq $expected.nativeSha256) -and ($done.exploitabilityBb -le 0.002)) 'native execution identity or quality differs'
  $rootPage=Call 'real_turn_solution_query' @{solutionId=$done.result.id;path=@();player=0}
  Require ($rootPage.node.kind -eq 'decision') 'root page was not a decision'
  $raise=Call 'real_turn_solution_query' @{solutionId=$done.result.id;path=@((Action 1));player=1}
  Require (@($raise.node.actions).Count -eq 3) 'facing-bet raise missing'
  $steps=@((Action 0),(Action 0),(Deal '4s'),(Action 0),(Action 0),(Deal '5s'))
  $q=@{solutionId=$done.result.id;path=$steps;player=1}
  $river=Call 'real_turn_solution_query' $q
  Require (($river.node.board -join ',') -eq '2c,3d,7h,4s,5s') 'turn and river path differs'
  $snapshot=$river|ConvertTo-Json -Depth 24 -Compress
  Log "completed audited flop with raises, selected turn and river ($($done.iterations) rounds)"
  $view=@{solution=$done.result;path=@();turnPath=$steps;labels=@();player=1;hand='';hero='KdKc';metric='ev';showAll=$false;offset=0}
  Call 'real_browse_save' @{view=$view} | Out-Null
  $study=Call 'real_study_save' @{name='Offline original HU';input=@{draft=@{name='Original candidate'}}}
  $s2=Call 'real_spec_create' @{caseId=$c.ref.id;targetNashConvPotFraction=0.00000001;maxSeconds=60}
  $pending=Call 'real_analysis_start' @{specId=$s2.ref.id}
  Call 'real_analysis_cancel' @{jobId=$pending.ref.id}|Out-Null
  $stopped=Await-Job $pending.ref.id
  Require (($stopped.status -eq 'cancelled') -and !$stopped.result) 'cancel produced a solution or did not stop'
  Log 'cancel completed without an artifact'
  Stop-Workbench
  Start-Workbench
  $reopened=Call 'real_turn_solution_query' $q
  Require ( ($reopened|ConvertTo-Json -Depth 24 -Compress) -eq $snapshot ) 'reopened scene differs'
  $saved=Call 'real_study_get' @{studyId=$study.id}
  Require ($saved.id -eq $study.id) 'named study was not persisted'
  Stop-Workbench
  @{ok=$true;win=[Environment]::OSVersion.Version.ToString();packageSha256=$expected.candidateSha256;
    nativeSha256=$done.binaryHash;iterations=$done.iterations;exploitabilityBb=$done.exploitabilityBb;
    route='/solver/real';raise=$true;turnAndRiver=$true;cancel=$true;savedReopened=$true;starter=$true;productCommit=$pin.productCommit;starterManifestSha256=$expected.starterManifestSha256}|ConvertTo-Json |
    Set-Content -LiteralPath (Join-Path $out 'result.json') -Encoding utf8
}catch{
  Log "FAILED: $($_.Exception.Message)"
  @{ok=$false;error=$_.Exception.Message}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $out 'result.json') -Encoding utf8
  exit 1
}
