$ErrorActionPreference='Stop'
if($env:USERNAME -ne 'WDAGUtilityAccount'){throw 'Run only inside the Windows Sandbox.'}
$src='C:\Release'; $inputRoot='C:\Input'; $out='C:\Results'
$homePath=Join-Path $env:LOCALAPPDATA 'Riverline\CpuS3Trial'
$mark=Join-Path $homePath 'last-start.txt'
$trace=Join-Path $homePath 'startup-phases.txt'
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
 if($case.formal){$script:current.study=@{id=$s.id;version=$s.version;board=$s.input.draft.board;solutionId=$r.input.view.solution.id}}
 Log "old user study $studyId and solved reference $oldSolution readable"
}
# A browser window (including the external Edge used by the Practice driver)
# cannot prove this signed native workbench has dismissed its own cover.
function Capture-NativeEditor($process,[string]$phaseName,$rows,[long]$elapsedMs) {
 $captureClock=[Diagnostics.Stopwatch]::StartNew()
 Require ($phaseName -cin @('practice','restart-1','restart-2')) 'invalid native evidence phase'
 if(-not ('AskSolverNativeWindow' -as [type])){
  Add-Type -AssemblyName System.Drawing
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class AskSolverNativeWindow {
 [StructLayout(LayoutKind.Sequential)] public struct Rect {public int Left,Top,Right,Bottom;}
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd,out Rect rect);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
 [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hwnd,int cmd);
 [StructLayout(LayoutKind.Sequential)] public struct Point {public int X,Y;}
 [StructLayout(LayoutKind.Sequential)] private struct MouseInput {
  public int dx,dy;public uint mouseData,flags,time;public IntPtr extraInfo;
 }
 [StructLayout(LayoutKind.Sequential)] private struct Input {public uint type;public MouseInput mouse;}
 [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
 [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr hwnd,uint kind);
 [DllImport("user32.dll")] private static extern IntPtr SendMessageTimeout(IntPtr hwnd,uint msg,IntPtr wparam,IntPtr lparam,uint flags,uint timeout,out IntPtr result);
 [DllImport("user32.dll")] private static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
 [DllImport("user32.dll")] private static extern uint SendInput(uint count,[In] Input[] inputs,int size);
 // Windows can deny a background test process foreground rights. Use one
 // genuine pointer click on the identified window's non-interactive caption,
 // not a topmost override or a weakened screenshot/foreground predicate.
 public static Point[] CaptionCandidates(Rect r) {
  if(r.Right-r.Left<600||r.Bottom-r.Top<400) return new Point[0];
  int x=r.Left+(r.Right-r.Left)/2;
  return new Point[] {new Point{X=x,Y=r.Top+12},new Point{X=x,Y=r.Top+18},new Point{X=x,Y=r.Top+24}};
 }
 private static bool CaptionHit(IntPtr hwnd,uint expectedPid,Point p) {
  uint owner;
  if(!IsWindowVisible(hwnd)||IsIconic(hwnd)||GetWindowThreadProcessId(hwnd,out owner)==0||owner!=expectedPid) return false;
  if(p.X<short.MinValue||p.X>short.MaxValue||p.Y<short.MinValue||p.Y>short.MaxValue) return false;
  IntPtr hit=WindowFromPoint(p);
  if(hit==IntPtr.Zero||GetAncestor(hit,2)!=hwnd||GetWindowThreadProcessId(hit,out owner)==0||owner!=expectedPid) return false;
  // WM_NCHITTEST == HTCAPTION excludes client controls, system buttons,
  // resize borders, other windows and unsupported custom title bars.
  IntPtr result;
  int packed=(p.X&0xffff)|((p.Y&0xffff)<<16);
  return SendMessageTimeout(hwnd,0x84,IntPtr.Zero,new IntPtr(packed),3,250,out result)!=IntPtr.Zero&&result.ToInt64()==2;
 }
 public static bool ClickVerifiedCaption(IntPtr hwnd,uint expectedPid,Rect visible) {
  Rect current;
  if(!GetWindowRect(hwnd,out current))return false;
  foreach(Point point in CaptionCandidates(visible)) {
   if(point.X<current.Left||point.X>=current.Right||point.Y<current.Top||point.Y>=current.Bottom||!CaptionHit(hwnd,expectedPid,point))continue;
   if(!SetCursorPos(point.X,point.Y))return false;
   Point actual;
   if(!GetCursorPos(out actual)||actual.X!=point.X||actual.Y!=point.Y||!CaptionHit(hwnd,expectedPid,actual))return false;
   var down=new Input{mouse=new MouseInput{flags=2}};
   var up=new Input{mouse=new MouseInput{flags=4}};
   int size=Marshal.SizeOf(typeof(Input));
   uint sent=SendInput(2,new Input[]{down,up},size);
   if(sent==1) SendInput(1,new Input[]{up},size); // release incomplete press, then fail
   return sent==2;
  }
  return false;
 }

}
"@
  [void][AskSolverNativeWindow]::SetProcessDPIAware()
 }
 $process.Refresh();$hwnd=$process.MainWindowHandle
 Require (!$process.HasExited -and $hwnd -ne [IntPtr]::Zero -and [AskSolverNativeWindow]::IsWindowVisible($hwnd)) 'native workbench has no visible window'
 if([AskSolverNativeWindow]::IsIconic($hwnd)){[void][AskSolverNativeWindow]::ShowWindowAsync($hwnd,9)}
 [void][AskSolverNativeWindow]::SetForegroundWindow($hwnd)
 try{$activate=New-Object -ComObject WScript.Shell;[void]$activate.AppActivate($process.Id)}catch{}
 $foregroundId=[uint32]0;$until=(Get-Date).AddSeconds(5)
 do{
  Start-Sleep -Milliseconds 150
  [void][AskSolverNativeWindow]::GetWindowThreadProcessId([AskSolverNativeWindow]::GetForegroundWindow(),[ref]$foregroundId)
 }while(($foregroundId -ne $process.Id -or [AskSolverNativeWindow]::GetForegroundWindow() -ne $hwnd) -and (Get-Date)-lt $until)
 if($foregroundId -ne $process.Id -or [AskSolverNativeWindow]::GetForegroundWindow() -ne $hwnd){
  Require ($env:USERNAME -ceq 'WDAGUtilityAccount' -and $case.formal -and $inputRoot -ceq 'C:\Input' -and $out -ceq 'C:\Results') 'native pointer input is allowed only for this isolated formal guest'
  $process.Refresh()
  Require (!$process.HasExited -and $process.MainWindowHandle -eq $hwnd -and [AskSolverNativeWindow]::IsWindowVisible($hwnd) -and ![AskSolverNativeWindow]::IsIconic($hwnd)) 'native workbench changed before input'
  $bounds=New-Object AskSolverNativeWindow+Rect
  Require ([AskSolverNativeWindow]::GetWindowRect($hwnd,[ref]$bounds)) 'could not identify native caption region'
  $clip=[Drawing.Rectangle]::Intersect([Drawing.Rectangle]::FromLTRB($bounds.Left,$bounds.Top,$bounds.Right,$bounds.Bottom),[Windows.Forms.SystemInformation]::VirtualScreen)
  $clipRect=New-Object AskSolverNativeWindow+Rect
  $clipRect.Left=$clip.Left;$clipRect.Top=$clip.Top;$clipRect.Right=$clip.Right;$clipRect.Bottom=$clip.Bottom
  Require ([AskSolverNativeWindow]::ClickVerifiedCaption($hwnd,[uint32]$process.Id,$clipRect)) 'verified native caption input failed'
  Log "native verified caption click pid=$($process.Id) requested foreground"
  $until=(Get-Date).AddSeconds(5)
  do{
   Start-Sleep -Milliseconds 150
   [void][AskSolverNativeWindow]::GetWindowThreadProcessId([AskSolverNativeWindow]::GetForegroundWindow(),[ref]$foregroundId)
  }while(($foregroundId -ne $process.Id -or [AskSolverNativeWindow]::GetForegroundWindow() -ne $hwnd) -and (Get-Date)-lt $until)
 }
 Require ($foregroundId -eq $process.Id -and [AskSolverNativeWindow]::GetForegroundWindow() -eq $hwnd -and ![AskSolverNativeWindow]::IsIconic($hwnd)) 'the signed native workbench is not foreground'
 # Let the real native window repaint following the readiness transition; no product delay is introduced.
 Start-Sleep -Milliseconds 300
 $rect=New-Object AskSolverNativeWindow+Rect
 Require ([AskSolverNativeWindow]::GetWindowRect($hwnd,[ref]$rect)) 'could not get native window bounds'
 $visible=[Drawing.Rectangle]::Intersect([Drawing.Rectangle]::FromLTRB($rect.Left,$rect.Top,$rect.Right,$rect.Bottom),[Windows.Forms.SystemInformation]::VirtualScreen)
 Require ($visible.Width -ge 600 -and $visible.Height -ge 400) 'native editor is not fully available for inspection'
 $name="native-$phaseName.png";$path=Join-Path $out $name
 $bmp=New-Object Drawing.Bitmap $visible.Width,$visible.Height
 try{
  $g=[Drawing.Graphics]::FromImage($bmp)
  try{$g.CopyFromScreen($visible.Location,[Drawing.Point]::Empty,$visible.Size)}finally{$g.Dispose()}
  [void][AskSolverNativeWindow]::GetWindowThreadProcessId([AskSolverNativeWindow]::GetForegroundWindow(),[ref]$foregroundId)
  Require ($foregroundId -eq $process.Id -and [AskSolverNativeWindow]::GetForegroundWindow() -eq $hwnd -and [AskSolverNativeWindow]::IsWindowVisible($hwnd)) 'native window stopped being visible during capture'
  $colors=New-Object 'System.Collections.Generic.HashSet[int]'
  for($y=0;$y -lt 20;$y++){for($x=0;$x -lt 20;$x++){
    [void]$colors.Add($bmp.GetPixel([int][Math]::Floor(($bmp.Width-1)*$x/19),[int][Math]::Floor(($bmp.Height-1)*$y/19)).ToArgb())
  }}
  Require ($colors.Count -ge 8) 'native evidence is blank or occluded'
  $bmp.Save($path,[Drawing.Imaging.ImageFormat]::Png)
 }finally{$bmp.Dispose()}
 return @{pid=$process.Id;elapsedMs=($elapsedMs+$captureClock.ElapsedMilliseconds);trace=@($rows);foregroundPid=$foregroundId;image=$name;sha256=(Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant();width=$visible.Width;height=$visible.Height}
}
function Open-App([string]$exe,[string]$commit){
 if(Test-Path -LiteralPath $mark){Remove-Item -LiteralPath $mark}
 if(Test-Path -LiteralPath $trace){Remove-Item -LiteralPath $trace}
 $requireReady=$case.formal -and ($commit -ceq $case.targetCommit)
 $elapsed=[Diagnostics.Stopwatch]::StartNew()
 Log "cold-launch requested commit=$commit"
 $script:launcher=Start-Process -FilePath $exe -PassThru -WindowStyle Hidden
 $priorMark=""
 $until=(Get-Date).AddSeconds(250)
 do{
  Start-Sleep -Milliseconds 350
  if($launcher.HasExited){throw "launcher exited $($launcher.ExitCode)"}
  if(Test-Path -LiteralPath $mark){
   try{$line=[IO.File]::ReadAllText($mark)}catch{continue}
   if ($line.Trim() -ne $priorMark) {
      $priorMark=$line.Trim(); Log ("startup milestone at "+$elapsed.ElapsedMilliseconds+" ms: "+$priorMark)
   }
   if($line -match 'offline-page-loaded:(http://127\.0\.0\.1:[0-9]+)/solver/real'){
    $script:base=$Matches[1]
    $build=Invoke-RestMethod "$base/build.json" -TimeoutSec 5
    Require ($build.productCommit -eq $commit -and !$build.dirty) "unexpected installed source: $($build.productCommit)"
    if($case.formal){$wantVersion=if($commit -ceq $case.baseCommit){$case.baseTag.Substring(1)}else{$case.targetTag.Substring(1)};Require ($build.productVersion -ceq $wantVersion) "installed version differs from signed tag";$script:current.build=@{commit=$build.productCommit;version=$build.productVersion;dirty=$build.dirty};$script:current.exeSha256=(Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()}
    $rows=@()
    # PS5 Get-Content decorates each line with provider metadata. Serializing
    # those wrapped objects at depth 18 can traverse the provider graph.
    if(Test-Path -LiteralPath $trace){try{$rows=@([IO.File]::ReadAllLines($trace))}catch{continue}}
    if($requireReady -or $rows.Count -gt 0){
      # The original published baseline may legitimately predate startup phases.
      # A candidate must never fall back to navigation-only readiness.
      if(!($rows -match '^\d+	editor-ready$')){continue}
    }
    $script:desk=Get-Process 'AskSolver-Workbench','Riverline-CPU-Workbench' -ErrorAction SilentlyContinue|Where-Object MainWindowTitle -eq 'AskSolver'|Select-Object -First 1
    Require ($null -ne $desk) 'desktop window not found'
    $script:folder=Split-Path $desk.Path
    if($requireReady){
      Require (@($rows -match '^\d+	desktop-start$').Count -eq 1 -and @($rows -match "^\d+	desktop-pid:$($desk.Id)$").Count -eq 1 -and @($rows -match '^\d+	editor-ready$').Count -eq 1) 'readiness trace does not belong to this native process'
      $script:current.native=Capture-NativeEditor $desk $current.phase $rows $elapsed.ElapsedMilliseconds
      Log "native editor-ready screenshot $($current.native.image) pid=$($desk.Id)"
    }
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
 if($case.formal){$script:current.exitCode=$launcher.ExitCode}
 Log "normal close (exit=0)"
}
function Assert-Inventory([string]$folder,[string]$point="unknown") {
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $zip=[IO.Compression.ZipFile]::OpenRead("$inputRoot\candidate.zip"); $set=New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
 $files=@{}; $count=0; try {
  $sha=[Security.Cryptography.SHA256]::Create()
  foreach($e in $zip.Entries){
   if(!$e.Name){continue}
   $f=[IO.Path]::GetFullPath((Join-Path $folder $e.FullName))
   Require ($f.StartsWith($folder+'\',[StringComparison]::OrdinalIgnoreCase)) 'unexpected zip entry'
   [void]$set.Add($f)
   Require (Test-Path -LiteralPath $f -PathType Leaf) "missing file $($e.FullName)"
   $stream=$e.Open(); try {$want=[BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose()}
    $actual=(Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash
   Require ($actual -eq $want) "modified $($e.FullName)"
   $files[$e.FullName.Replace('\','/')]=$actual.ToLowerInvariant()
   $count++
  }
  $extra=@(Get-ChildItem -LiteralPath $folder -File -Recurse -Force|Where-Object {!$set.Contains($_.FullName)})
  Require ($extra.Count -eq 0) "unexpected file count $($extra.Count): $($extra.Name)"
  if($case.formal){$script:current.inventory[$point]=@{files=$files;extras=@($extra.Name|Where-Object {$_})}}
  Log "payload inventory exact: files=$count extras=0 changed=0"
 }finally{$zip.Dispose()}
}
function Assert-Active([string]$point="unknown") {
 $st=[IO.File]::ReadAllText($statePath)|ConvertFrom-Json
 Require ($st.Highest -eq $targetSerial -and $st.Active -ceq $wire -and !$st.Pending -and !$st.Recovered -and !$st.Rollback) 'unexpected active state / recovery occurred'
 if($case.formal){$script:current.state[$point]=$st}
 Log "signed candidate active: serial $targetSerial, no rollback or recovery"
}
try{
 $case=[IO.File]::ReadAllText("$inputRoot\lifecycle.json")|ConvertFrom-Json
 if($case.formal){Require ($case.nativeReadyProtocol -ceq "cover-retired/1") "unknown native startup proof contract"}
 Require ($case.baseCommit -cmatch '^[0-9a-f]{40}$' -and $case.targetCommit -cmatch '^[0-9a-f]{40}$' -and $case.baseCommit -ne $case.targetCommit) 'bad fixture commits'
 Require ($case.baseOfflineExe -cmatch '^AskSolver-[0-9]+\.[0-9]+\.[0-9]+-win-x64-offline\.exe$') 'bad fixture source'
 $baseTag=$case.baseCommit; $candidate=$case.targetCommit
 $script:targetSerial=$case.targetSerial
 $script:current=@{};$phases=@()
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
 if($case.formal){$old=@{id=$studyId;version=$record.version;board=$record.input.draft.board;solutionId=$oldSolution;build=$current.build;exeSha256=$current.exeSha256;exitCode=$current.exitCode}}
 if($case.formal -or (Test-Path "$inputRoot\candidate.delta.ticket")) {
   Open-App "$inputRoot\sealed-test-launcher.exe" $baseTag
   Read-OldStudy; Close-App
 }
 $wire=[IO.File]::ReadAllText("$inputRoot\candidate.ticket")
 $parts=$wire.Split([char]10); $digest=$parts[4]
 Require ((Get-FileHash "$inputRoot\candidate.zip" -Algorithm SHA256).Hash.ToLowerInvariant() -eq $digest) 'test signed payload digest mismatch'
 & "$inputRoot\stage.exe"
 Require ($LASTEXITCODE -eq 0) 'production update staging failed'
 $staged=[IO.File]::ReadAllText($statePath)|ConvertFrom-Json
 Require ($staged.Pending -ceq $wire -and $staged.Highest -eq $targetSerial) 'staging did not persist signed pending ticket'
 $transport=if(Test-Path "$inputRoot\candidate.delta.ticket"){'delta'}else{'full'}
 Log "production $transport UpdateStage.Apply authenticated and staged via offline fixture transport"
 $script:current=@{phase="practice";state=@{};inventory=@{}}
 Open-App "$inputRoot\sealed-test-launcher.exe" $candidate
 Assert-Active "open"; Assert-Inventory $folder "open"
 Read-OldStudy
 $hand=Call-Product 'game_create' @{players=2;botId='baseline-heuristic/1';positionMode='fixed';fixedPosition=0}
 Require ([bool]$hand.id -and !$hand.complete) 'practice hand not actionable'
 $lines=& "$folder\node.exe" "$inputRoot\test-sealed-practice-click.mjs" $base $hand.id $out
 Require ($LASTEXITCODE -eq 0) 'real rendered Practice click/settlement failed'
 foreach($line in $lines){Log $line}
 $settled=Call-Product 'game_get' @{handId=$hand.id}
 Require ($settled.id -eq $hand.id -and $settled.complete) 'practice action did not settle'
 if($case.formal){$script:current.practice=@{beforeId=$hand.id;beforeComplete=$hand.complete;afterId=$settled.id;afterComplete=$settled.complete}}
 Log 'real product Practice creation, human fold and settlement'
 $firstFolder=$folder
 Close-App; Assert-Inventory $firstFolder "closed"; Assert-Active "closed"
 if($case.formal){$phases+=@($current)}
 foreach($i in 1,2){
   $script:current=@{phase="restart-$i";state=@{};inventory=@{}}
   Open-App "$inputRoot\sealed-test-launcher.exe" $candidate
   Require ($folder -eq $firstFolder) 'original launcher selected another version'
   Assert-Inventory $folder "open"; Assert-Active "open"; Read-OldStudy
   Close-App; Assert-Inventory $firstFolder "closed"; Assert-Active "closed"
 if($case.formal){$phases+=@($current)}
   Log "cold restart $i complete"
 }
 if($case.formal){
   $inputHashes=@{};foreach($n in @('candidate-standard.exe','candidate.zip','candidate.ticket','sealed-test-launcher.exe')){ $inputHashes[$n]=(Get-FileHash -LiteralPath (Join-Path $inputRoot $n)).Hash.ToLowerInvariant() }
   if($transport -eq 'delta'){foreach($n in @('candidate.delta','candidate.delta.ticket')){$inputHashes[$n]=(Get-FileHash -LiteralPath (Join-Path $inputRoot $n)).Hash.ToLowerInvariant()}}
   $report=@{schema=1;case=$case;guest=$env:USERNAME;transport=$transport;old=$old;pending=$staged;phases=$phases;inputHashes=$inputHashes}
   # Serialize only the observed plain field graph and write the complete JSON.
   # No provider-decorated file reads enter the receipt.
   $serialized=$report|ConvertTo-Json -Depth 18 -Compress
   [IO.File]::WriteAllText("$out\observations.json",$serialized,[Text.UTF8Encoding]::new($false))
 }
 Set-Content -LiteralPath "$out\status.txt" -Value 'PASS'
}catch{Log ("FAIL "+$_+" at "+$_.ScriptStackTrace);Set-Content -LiteralPath "$out\status.txt" -Value 'FAIL'}

# Each formal transport starts in a fresh guest; shutdown only the disposable Sandbox.
if($case.formal){& shutdown.exe /s /t 5 /f | Out-Null}
