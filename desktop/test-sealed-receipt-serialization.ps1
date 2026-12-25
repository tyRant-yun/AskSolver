# Exercise the same primitive file reads and full-shaped report JSON using
# Windows PowerShell 5.1. No native input, process launch, or solver.
$ErrorActionPreference='Stop'
function Assert([bool]$ok,[string]$why){if(!$ok){throw $why}}
$source=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'test-sealed-practice-guest.ps1'))
Assert ($source.Contains('[IO.File]::ReadAllLines($trace)') -and !$source.Contains('Get-Content -LiteralPath $trace')) 'guest must not retain provider-wrapped startup trace lines'
$dir=Join-Path ([IO.Path]::GetTempPath()) ('asks-receipt-test-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($dir)
$tracePath=Join-Path $dir 'trace.txt'
$jsonPath=Join-Path $dir 'state.json'
$outPath=Join-Path $dir 'observations.json'
try {
  $trace=[string[]]@("0`tdesktop-start","1`tdesktop-pid:100","3`tlocal-child-started","4`tpinned-runtime-ready; preparing WebView2","5`twebview-runtime-present","6`twebview-initialized","8`tnavigating","9`toffline-page-loaded","11`teditor-ready")
  [IO.File]::WriteAllLines($tracePath,$trace,[Text.UTF8Encoding]::new($false))
  [IO.File]::WriteAllText($jsonPath,'{"Highest":15,"Active":"signed-fixture-ticket","Pending":null,"Recovered":false,"Rollback":false}',[Text.UTF8Encoding]::new($false))
  $rows=@([IO.File]::ReadAllLines($tracePath))
  $state=[IO.File]::ReadAllText($jsonPath)|ConvertFrom-Json
  $files=@{}
  for($i=0;$i -lt 568;$i++){$files[('fixture/path-{0:d4}.bin' -f $i)]='a'*64}
  $identity=@{id='study-fixture';version=1;board='9c 6s 2d';solutionId='real-solution-fixture'}
  $build=@{commit='b'*40;version='0.3.7';dirty=$false}
  $old=@{id=$identity.id;version=1;board=$identity.board;solutionId=$identity.solutionId;build=@{commit='c'*40;version='0.3.6';dirty=$false};exeSha256='d'*64;exitCode=0}
  $phases=@()
  foreach($name in 'practice','restart-1','restart-2'){
    $native=@{pid=100;foregroundPid=100;image="native-$name.png";elapsedMs=12;trace=@($rows);width=1280;height=800;sha256='e'*64}
    $current=@{phase=$name;build=$build;exeSha256='f'*64;exitCode=0;study=$identity;native=$native;state=@{open=$state;closed=$state};inventory=@{open=@{files=$files;extras=@()};closed=@{files=$files;extras=@()}}}
    if($name -eq 'practice'){$current.practice=@{beforeId='hand-fixture';beforeComplete=$false;afterId='hand-fixture';afterComplete=$true}}
    $phases+=@($current)
  }
  $report=@{schema=1;case=@{formal=$true;nativeReadyProtocol='cover-retired/1';targetCommit='b'*40;baseCommit='c'*40;targetSerial=15};guest='WDAGUtilityAccount';transport='full';old=$old;pending=$state;phases=$phases;inputHashes=@{'candidate-standard.exe'='1'*64;'candidate.zip'='2'*64;'candidate.ticket'='3'*64;'sealed-test-launcher.exe'='4'*64}}
  $clock=[Diagnostics.Stopwatch]::StartNew()
  $serialized=$report|ConvertTo-Json -Depth 18 -Compress
  [IO.File]::WriteAllText($outPath,$serialized,[Text.UTF8Encoding]::new($false))
  $ms=$clock.ElapsedMilliseconds
  $round=[IO.File]::ReadAllText($outPath)|ConvertFrom-Json
  Assert ($ms -lt 5000) "plain representative lifecycle receipt took too long: ${ms}ms"
  Assert ($round.phases.Count -eq 3 -and $round.schema -eq 1 -and $round.guest -ceq 'WDAGUtilityAccount') 'report structure'
  Assert (!$serialized.Contains('"PSPath"') -and !$serialized.Contains('"PSProvider"')) 'provider metadata entered receipt'
  Assert ($round.old.solutionId -ceq $old.solutionId -and $round.pending.Active -ceq 'signed-fixture-ticket') 'old/pending fields changed'
  foreach($phase in $round.phases){
    Assert ($phase.native.trace.Count -eq $trace.Count -and @($phase.native.trace|Where-Object {$_ -isnot [string]}).Count -eq 0) 'trace must roundtrip as primitive strings'
    for($i=0;$i -lt $trace.Count;$i++){Assert ($phase.native.trace[$i] -ceq $trace[$i]) 'trace line changed'}
    foreach($point in 'open','closed'){
      $inventory=$phase.inventory.$point
      Assert (@($inventory.files.PSObject.Properties).Count -eq 568 -and @($inventory.extras).Count -eq 0) 'complete 568-file inventory was lost'
      Assert (($inventory.files.'fixture/path-0567.bin') -ceq ('a'*64) -and $phase.state.$point.Highest -eq 15) 'hash/state data changed'
    }
  }
  Assert ($round.phases[0].practice.beforeComplete -eq $false -and $round.phases[0].practice.afterComplete -eq $true -and $round.phases[0].practice.beforeId -ceq $round.phases[0].practice.afterId) 'practice identity/settlement changed'
  Write-Output ("PASS: full-shaped 3-phase / 6x568-file receipt roundtrips as primitives; bytes="+(Get-Item -LiteralPath $outPath).Length+" serializeWriteMs="+$ms)
} finally {
  foreach($p in $tracePath,$jsonPath,$outPath){if([IO.File]::Exists($p)){[IO.File]::Delete($p)}}
  if([IO.Directory]::Exists($dir)){[IO.Directory]::Delete($dir)}
}
