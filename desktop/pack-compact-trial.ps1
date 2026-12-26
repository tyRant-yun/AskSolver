param(
 [Parameter(Mandatory=$true)][string]$Stage,
 [Parameter(Mandatory=$true)][string]$WebViewFiles,
 [Parameter(Mandatory=$true)][string]$OutputFile,
 [string]$OfflineOutputFile,
 [string]$UpdatePublicKey,
 [ValidateRange(0,999999999)][int]$UpdateSequence=0,
 [string]$ChromiumExe='C:\Program Files\Google\Chrome\Application\chrome.exe'
)
# Produce local artifacts only. Publishing is a separate authorized operation.
$ErrorActionPreference='Stop'
Set-Location (Resolve-Path "$PSScriptRoot/..")
$root=(Resolve-Path -LiteralPath $Stage).Path
$payload=Join-Path $root 'payload'
. (Join-Path $PSScriptRoot 'sealed-file-policy.ps1')
Assert-SealedFileSet @((Get-ChildItem -LiteralPath $payload -File -Recurse -Force).FullName)
if([bool]$UpdatePublicKey -ne ($UpdateSequence -gt 0)){throw 'Use UpdatePublicKey and UpdateSequence together'}
$first=$UpdateSequence -eq 1
if($first -and !$OfflineOutputFile){throw 'First release requires both standard and offline launchers'}
if($UpdatePublicKey){
 $entry=Get-Content -LiteralPath "$PSScriptRoot/IndependentCpuDesktop.cs" -Raw
 if($entry.Contains('CpuS3Trial') -or !$entry.Contains('Local\AskSolver.PolicyV1') -or
    $entry -notmatch '"AskSolver"\s*,\s*"PolicyV1"'){throw 'Integrate the PolicyV1 desktop data root and mutex before packaging'}
}
if($first){
 # Check the locally reviewed SPKI and notice key separation without a network readback.
 node --import tsx (Join-Path $PSScriptRoot 'verify-policy-pin.mjs') (Resolve-Path -LiteralPath $UpdatePublicKey).Path
}else{
 $noticeArgs=@("--import","tsx",(Join-Path $PSScriptRoot "../scripts/verify-notice-pins.ts"))
 if($UpdatePublicKey){$noticeArgs+=(Resolve-Path -LiteralPath $UpdatePublicKey).Path}
 node @noticeArgs
}
if($LASTEXITCODE){throw "Announcement trust is not approved for this package"}
$updates=@()
$bootstrapUpdates=@()
$uiUpdates=@()
if($UpdatePublicKey){
 $anchor=Join-Path $root 'ReleasePin.cs'
 node (Join-Path $PSScriptRoot 'update-release.mjs') anchor (Resolve-Path -LiteralPath $UpdatePublicKey).Path $UpdateSequence $anchor
 if($LASTEXITCODE){throw 'Release trust configuration failed'}
 $updates=@('/define:RIVERLINE_UPDATES',$anchor,(Join-Path $PSScriptRoot 'UpdateStore.cs'))
 $uiUpdates=@((Join-Path $PSScriptRoot 'DesktopUpdates.cs'),(Join-Path $PSScriptRoot 'UpdateDelta.cs'))
 $bootstrapUpdates=@('/reference:System.Web.Extensions.dll',(Join-Path $PSScriptRoot 'UpdateBootstrap.cs'))
}
$build=Get-Content "$payload/dist/build.json" -Raw|ConvertFrom-Json
$version=(Get-Content -LiteralPath "$PSScriptRoot/../package.json" -Raw|ConvertFrom-Json).version
if($build.productVersion -cne $version){throw 'Build product version differs from source package'}
$head=git rev-parse HEAD
if($LASTEXITCODE -or $head -cnotmatch '^[0-9a-f]{40}$'){throw 'Missing product commit'}
$dirty=git status --porcelain
if($LASTEXITCODE -or $dirty -or $build.dirty -isnot [bool] -or $build.dirty -or $build.productCommit -cne $head){throw 'Rebuild clean product trial'}
if(Test-Path -LiteralPath $OutputFile){throw 'Fresh trial destination required'}
if($OfflineOutputFile -and ((Test-Path -LiteralPath $OfflineOutputFile) -or
  [IO.Path]::GetFullPath($OfflineOutputFile) -eq [IO.Path]::GetFullPath($OutputFile))){throw 'Separate fresh offline destination required'}
node (Join-Path $PSScriptRoot "source-license.mjs") verify $payload
if($LASTEXITCODE){throw "Missing or invalid packaged Corresponding Source"}
# New direct storage producer capabilities are a sealed payload property, not a UI flag.
$storagePin=Get-Content -LiteralPath "$PSScriptRoot/../contracts/solver/resident-worker.json" -Raw|ConvertFrom-Json
if($storagePin.storageTargetProtocol -eq 'asksolver-storage-target/1'){
 function Assert-StorageCapability($cap,[string]$source,[string[]]$profiles){
  if(!$cap -or $cap.protocol -cne 'asksolver-storage-target/1' -or $cap.sourceCommit -cne $source -or
    $cap.buildSha256 -cnotmatch '^[0-9a-f]{64}$' -or (($cap.profiles -join '|') -cne ($profiles -join '|')) -or
    $cap.files.Count -lt 1 -or $cap.files.Count -gt 128){throw 'Storage capability not sealed'}
  $seen=@{}
  foreach($f in $cap.files){
   if($f.path -cnotmatch '^[a-zA-Z0-9_.-]+(/[a-zA-Z0-9_.-]+)+$' -or ($f.path.Split('/')|Where-Object {$_ -in @('.','..')}) -or
     $f.sha256 -cnotmatch '^[0-9a-f]{64}$' -or $seen.ContainsKey($f.path)){throw 'Invalid storage capability inventory'}
   $seen[$f.path]=$true
   $path=Join-Path $payload $f.path
   if(!(Test-Path -LiteralPath $path -PathType Leaf) -or
     ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -cne $f.sha256)){throw 'Storage capability file mismatch'}
  }
 }
 $cpuPin=Get-Content -LiteralPath "$PSScriptRoot/../contracts/solver/compact-worker.json" -Raw|ConvertFrom-Json
 $cpuMeta=Get-Content -LiteralPath "$payload/compact/manifest.json" -Raw|ConvertFrom-Json
 Assert-StorageCapability $cpuMeta.storageTargets $cpuPin.sourceCommit @('s3-valued-full/1','s3-valued-standard/1','s3-valued-compact/1','policy-lossless-1')
 if(($cpuMeta.storageTargets.policyStartStreets -join '|') -cne 'flop|turn|river'){throw 'New Product policy storage requires verified CPU all-street capability'}
 if($cpuMeta.storageTargets.policyEvaluationProtocol -cne 'fixed-policy-hybrid/1'){throw 'Verified hybrid policy evaluator required'}
 foreach($module in @('policy_equity.py','policy_hybrid.py','policy_lock.py','policy_lock_cli.py','policy_window.py','policy_window_view.py')){
  $relative="solver/study/$module"
  $bound=@($cpuMeta.files | Where-Object {$_.path -ceq $relative})
  $file=Join-Path "$payload/compact" $relative
  if($bound.Count -ne 1 -or !(Test-Path -LiteralPath $file -PathType Leaf) -or
     $bound[0].sha256 -cnotmatch '^[0-9a-f]{64}$' -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $bound[0].sha256){throw 'Verified policy window module closure required'}
 }

 if(Test-Path -LiteralPath "$payload/gpu"){
  $gpuMeta=Get-Content -LiteralPath "$payload/gpu/resident-manifest.json" -Raw|ConvertFrom-Json
  $policy=$gpuMeta.storageTargets.gpuPolicy
  if(!$policy -or $policy.producer -cne 'gpu-native-frozen-policy/1' -or $policy.encoderSha256 -cnotmatch '^[0-9a-f]{64}$' -or
     $policy.recovery -cne 'asksolver-gpu-native-policy-recovery/1' -or (($gpuMeta.storageTargets.policyStartStreets -join '|') -cne 'flop')){throw 'New Product GPU policy capability not sealed'}
  foreach($module in @('policy_equity.py','policy_hybrid.py')){
   if(@($gpuMeta.storageTargets.files | Where-Object {$_.path -ceq "study-runtime/study/$module"}).Count -ne 1){throw 'GPU policy evaluator dependency not sealed'}
  }
  Assert-StorageCapability $gpuMeta.storageTargets $storagePin.mainlineWorkerSource @('s3-valued-full/1','s3-valued-standard/1','s3-valued-compact/1','policy-lossless-1')
 }
}
$proofName=if($UpdatePublicKey){"upgrade.ok"}else{"final.ok"}
$inventoryPath=if($first){"$root/policy-files.json"}else{"$root/accept/$proofName"}
$proof=Get-Content -LiteralPath $inventoryPath -Raw|ConvertFrom-Json -AsHashtable
if($first){
 $files=@(Get-ChildItem -LiteralPath $payload -File -Recurse -Force)
 if($files.Count -ne $proof.Count){throw 'Fresh stage file set changed'}
 foreach($f in $files){
  $name=[IO.Path]::GetRelativePath($payload,$f.FullName).Replace('\','/')
  if(!$proof.ContainsKey($name)){throw "Unrecorded stage file $name"}
 }
}
if(Test-Path -LiteralPath "$payload/Riverline-CPU-Workbench.exe"){throw 'Old workbench alias in Policy stage'}
$required=@('LICENSE','LICENSE-SCOPE.md','CORRESPONDING-SOURCE.md','skills/asksolver-research/LICENSE','research.cjs','skills/asksolver-research/SKILL.md','skills/asksolver-research/scripts/Find-AskSolver.ps1','INSTALL-AGENT.md','server.mjs','dist/index.html','compact-entry.py','compact/manifest.json','native/solver-manifest.json','engines/rules/helper.py')
if($first){$required+=@('engines/bot/source.json','node.exe','components.lock.json')}
if(Test-Path -LiteralPath "$payload/gpu"){
 $required+='gpu/resident-manifest.json'
 $required+='study-runtime/study/stream_eval.cpp'
}
foreach($item in $required){
 if(!$proof[$item]){throw "Build inventory missing $item"}
}
foreach($item in $proof.Keys){
 if((Get-FileHash -LiteralPath "$payload/$item").Hash -ne $proof[$item]){throw "Staged file changed $item"}
}
$web=@{
 'Microsoft.Web.WebView2.Core.dll'='43319ABB99F77A74CC7E05C987E8E3DC9029BFD95BB2BBB9EEF61C4976998313'
 'Microsoft.Web.WebView2.WinForms.dll'='AD7FA76950F997368C17E8CC83CBAA2E75F8F9B4E66AD793CED7DB82CB66CAEC'
 'WebView2Loader.dll'='37996D81F0F3A13E93549F74F722FCE25D70B00E93E4A470C34B75D7231BFD1D'
 'WEBVIEW2-SDK-LICENSE.txt'='0AF8F1B807512AAE39C2AC1AA4D0CAE65CABECB6FD554B8439A5162A0D6ECA55'
}
$runtime='webview2-runtime-x64.exe'
if(Get-ChildItem -LiteralPath $payload -Filter $runtime -Recurse -Force){throw 'Use a fresh payload without the WebView2 installer'}
if($OfflineOutputFile){
 $installer=Join-Path $WebViewFiles $runtime
 $expected='E5B687C6AC28691E4D367F2F697E702F387CAC7D41C3EACB28A81AF1661AD81B'
 if((Get-FileHash -LiteralPath $installer).Hash -ne $expected){throw 'WebView2 offline installer changed'}
}
foreach($file in $web.Keys){
 if((Get-FileHash "$WebViewFiles/$file").Hash -ne $web[$file]){throw "WebView2 input changed $file"}
 Copy-Item -LiteralPath "$WebViewFiles/$file" -Destination "$payload/$file"
}
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$core="$payload/Microsoft.Web.WebView2.Core.dll"
$win="$payload/Microsoft.Web.WebView2.WinForms.dll"
$legacy=(Get-Content "$payload/native/solver-manifest.json" -Raw|ConvertFrom-Json).solverCommit
$hash=$proof['native/solver-manifest.json'].ToLowerInvariant()
$pin=Join-Path $root 'BuildPin.cs'
[IO.File]::WriteAllText($pin,('internal static class DesktopBuildPin { public const string SourceCommit="'+$legacy+'"; public const string ManifestSha256="'+$hash+'"; }'))
$icon=Join-Path $root 'AskSolver.ico'
node (Join-Path $PSScriptRoot 'build-brand-icon.mjs') $icon (Resolve-Path -LiteralPath $ChromiumExe).Path
if($LASTEXITCODE){throw 'Icon build failed'}
$desktop=Join-Path $payload 'AskSolver-Workbench.exe'
$defines=@('/define:RIVERLINE_PRODUCT,RIVERLINE_PARALLEL_CPU,RIVERLINE_COMPACT_TRIAL')
& $csc @defines /nologo /codepage:65001 /target:winexe /platform:x64 "/win32icon:$icon" "/out:$desktop" "/reference:$core" "/reference:$win" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll @updates @uiUpdates (Join-Path $PSScriptRoot 'StartupCover.cs') (Join-Path $PSScriptRoot 'IndependentCpuDesktop.cs') $pin
if($LASTEXITCODE){throw 'Native desktop compile failed'}
function Write-Launcher([string]$zip,[string]$variant,[string]$destination) {
 $zipHash=(Get-FileHash $zip).Hash.ToLowerInvariant()
 $zipPin=Join-Path $root "$variant-PayloadPin.cs"
 [IO.File]::WriteAllText($zipPin,('internal static class DesktopPayloadPin { public const string Sha256="'+$zipHash+'"; }'))
 $candidate=Join-Path $root "AskSolver-$variant.exe"
 & $csc @defines /nologo /codepage:65001 /target:winexe /platform:x64 "/win32icon:$icon" "/out:$candidate" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll "/resource:$zip,Riverline.CpuPayload.zip" @updates @bootstrapUpdates (Join-Path $PSScriptRoot 'StartupCover.cs') (Join-Path $PSScriptRoot 'IndependentCpuBootstrap.cs') $zipPin
 if($LASTEXITCODE){throw 'Trial compile failed'}
 [IO.File]::Copy($candidate,$destination,$false)
 Get-FileHash -LiteralPath $destination | Format-List
}

$zip=Join-Path $root ('CpuTrial-'+[guid]::NewGuid().ToString('N')+'.zip')
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::Open($zip,[IO.Compression.ZipArchiveMode]::Create)
try{
 $files=Get-ChildItem -LiteralPath $payload -File -Recurse -Force
 Assert-SealedFileSet @($files.FullName)
 if($files.Count -gt 4096 -or ($files|Measure-Object Length -Sum).Sum -gt 650MB){throw 'Bootstrap size exceeded'}
 foreach($f in $files){
   $relative=[IO.Path]::GetRelativePath($payload,$f.FullName).Replace('\','/')
   [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$f.FullName,$relative,[IO.Compression.CompressionLevel]::Optimal)
 }
}finally{$archive.Dispose()}
if((Get-Item $zip).Length -gt 650MB){throw 'Standard update exceeds the 650 MiB ticket limit'}
Write-Launcher $zip standard $OutputFile
# Copy the exact standard archive before appending the pinned runtime. Never sign
# or stage the larger archive as an in-app update.
if($OfflineOutputFile){
 $offline=Join-Path $root 'offline-payload.zip'
 [IO.File]::Copy($zip,$offline,$false)
 try{
  $archive=[IO.Compression.ZipFile]::Open($offline,[IO.Compression.ZipArchiveMode]::Update)
  try{
   if($files.Count -ge 4096 -or (($files|Measure-Object Length -Sum).Sum + (Get-Item $installer).Length) -gt 650MB){throw 'Offline bootstrap size exceeded'}
   [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$installer,$runtime,[IO.Compression.CompressionLevel]::NoCompression)
  }finally{$archive.Dispose()}
  Write-Launcher $offline offline $OfflineOutputFile
 }finally{[IO.File]::Delete($offline)}
}
if($UpdatePublicKey){
 $updateZip=Join-Path $root 'AskSolver-policy-win-x64.zip'
 [IO.File]::Move($zip,$updateZip)
 $zipHash=(Get-FileHash $updateZip).Hash.ToLowerInvariant()
 $binding=@{channel='asksolver/tyRant-yun/AskSolver/win-x64/policy/1';productCommit=$head;productVersion=$build.productVersion;serial=$UpdateSequence;sha256=$zipHash;anchor=(Get-FileHash -LiteralPath $anchor).Hash.ToLowerInvariant()}
 if($first){
  $binding.standard=(Get-FileHash -LiteralPath $OutputFile).Hash.ToLowerInvariant()
  $binding.offline=(Get-FileHash -LiteralPath $OfflineOutputFile).Hash.ToLowerInvariant()
 }
 [IO.File]::WriteAllText("$updateZip.build.json",($binding|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
}
