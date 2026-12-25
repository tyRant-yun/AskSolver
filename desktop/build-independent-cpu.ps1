param(
  [string]$NativeExe,
  [string]$ExpectedNativeCommit,
  [switch]$IndependentCpu,
  [Parameter(Mandatory=$true)][string]$WebViewSdk,
  [Parameter(Mandatory=$true)][string]$OfflineWebViewInstaller,
  [Parameter(Mandatory=$true)][string]$StageRoot,
  [Parameter(Mandatory=$true)][string]$ExpectedProductCommit,
  [Parameter(Mandatory=$true)][string]$ChromiumExe,
  [string]$ResidentSolverSource,
  [string]$StudySolverSource,
  [switch]$OriginalProductCandidate
)
$ErrorActionPreference='Stop'
if(!$OriginalProductCandidate) { throw 'This path only builds the original product candidate.' }
$project=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
function Assert-ProductBaseline {
  Push-Location -LiteralPath $project
  try {
    $receipt=node desktop/require-main-baseline.mjs $ExpectedProductCommit
    if($LASTEXITCODE){throw 'Product baseline gate failed'}
    return $receipt | ConvertFrom-Json
  }finally{Pop-Location}
}
$baseline=Assert-ProductBaseline
if(!(Test-Path -LiteralPath $ChromiumExe -PathType Leaf)){throw 'A verified local Chromium executable is required for rendered product acceptance'}
if(!$IndependentCpu) {
  if($NativeExe){throw 'The default build uses the locked parallel CPU snapshot. Only -IndependentCpu accepts -NativeExe.'}
  $locked=(Get-Content -Raw -LiteralPath (Join-Path $project 'components.lock.json')|ConvertFrom-Json).components.solver.commit
  if($ExpectedNativeCommit -and $ExpectedNativeCommit -cne $locked){throw 'Wrong parallel solver snapshot'}
  $ExpectedNativeCommit=$locked
}
if($ExpectedNativeCommit -cnotmatch '^[0-9a-f]{40}$'){throw 'Invalid trusted native source pin'}
if(![IO.Path]::IsPathRooted($StageRoot)){throw 'Provide an absolute staging path'}
$root=[IO.Path]::GetFullPath($StageRoot)
if($root.Equals($project,[StringComparison]::OrdinalIgnoreCase) -or $root.StartsWith($project.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){
  throw 'Use an output directory outside the clean checkout'
}
if(Test-Path -LiteralPath $root){throw 'Use a fresh staging path'}
$parent=Split-Path -Parent $root; if(!(Test-Path -LiteralPath $parent -PathType Container)){throw 'Stage parent absent'}
$node=(Get-Command node).Source;
function Require-Publisher($file,$pattern){
  $sig=Get-AuthenticodeSignature -LiteralPath $file
  if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch $pattern){throw "Unverified dependency: $(Split-Path -Leaf $file)"}
}
Require-Publisher $node 'CN=OpenJS Foundation';
Require-Publisher $OfflineWebViewInstaller 'CN=Microsoft Corporation';
if(!$IndependentCpu){
  Push-Location -LiteralPath $project
  $beforeFlags=$env:RUSTFLAGS
  $beforeTarget=$env:CARGO_TARGET_DIR
  try{
    $env:RUSTFLAGS='-C target-feature=+crt-static'
    $env:CARGO_TARGET_DIR=Join-Path $root 'cpu-target'
    npm run components:check
    if($LASTEXITCODE){throw 'CPU snapshot verification failed'}
    npm run solver:build
    if($LASTEXITCODE){throw 'Parallel CPU build failed'}
    $NativeExe=Join-Path $env:CARGO_TARGET_DIR 'release/riverline-solver.exe'
    $queryPath=Join-Path $env:CARGO_TARGET_DIR 'release/query-session.exe'
  }finally{
    $env:RUSTFLAGS=$beforeFlags
    $env:CARGO_TARGET_DIR=$beforeTarget
    Pop-Location
  }
}
$nativePath=(Resolve-Path -LiteralPath $NativeExe).Path
$dependencyTool=(Get-Command objdump -ErrorAction Stop).Source
$imports=& $dependencyTool -p $nativePath | Select-String 'DLL Name'
if($LASTEXITCODE -or !$imports -or ($imports -match 'VCRUNTIME|MSVCP|api-ms-win-crt')) {
  throw 'Portable CPU payload must use static CRT; rebuild Rust with RUSTFLAGS=-C target-feature=+crt-static.'
}
if($IndependentCpu){
$description=(& $nativePath --describe)|ConvertFrom-Json
$requiredCapabilities=@('alternating-turn-tsv/2','factored-flop-review-tsv/1','bounded-river-tsv/2','typed-raise-menus/1')
if($OriginalProductCandidate){$requiredCapabilities+=@('guarded-job-stdin/1')}
if($LASTEXITCODE -or $description.sourceCommit -cne $ExpectedNativeCommit -or @($requiredCapabilities | Where-Object {-not ($description.capabilities -ccontains $_)}).Count){
  throw 'Formal CPU candidate lacks a verified entry street or sizing capability'
}
}else{
  $queryImports=& $dependencyTool -p $queryPath | Select-String 'DLL Name'
  if($LASTEXITCODE -or !$queryImports -or ($queryImports -match 'VCRUNTIME|MSVCP|api-ms-win-crt')){throw 'Non-portable CPU reader'}
}
$csc='C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$payload=Join-Path $root 'payload'; $engine=Join-Path $payload 'native'
New-Item -ItemType Directory -Path $engine -Force|Out-Null
function Copy-RootFile($src,$name){ Copy-Item -LiteralPath $src -Destination (Join-Path $payload $name) }
Copy-RootFile $node 'node.exe'
Copy-RootFile (Join-Path (Split-Path -Parent $node) 'LICENSE') 'NODE-LICENSE.txt'
Copy-RootFile $OfflineWebViewInstaller 'webview2-runtime-x64.exe'
Copy-RootFile (Join-Path $WebViewSdk 'LICENSE.txt') 'WEBVIEW2-SDK-LICENSE.txt'
$core=Join-Path $WebViewSdk 'lib\net462\Microsoft.Web.WebView2.Core.dll'
$win=Join-Path $WebViewSdk 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'
Copy-RootFile $core 'Microsoft.Web.WebView2.Core.dll'
Copy-RootFile $win 'Microsoft.Web.WebView2.WinForms.dll'
Copy-RootFile (Join-Path $WebViewSdk 'runtimes\win-x64\native\WebView2Loader.dll') 'WebView2Loader.dll'
if($IndependentCpu){
$engineFile=Join-Path $engine 'riverline-independent.exe'
Copy-Item -LiteralPath $nativePath -Destination $engineFile
$manifest=@{schema='riverline-independent-distribution/1';target='x86_64-pc-windows-msvc';sourceCommit=$ExpectedNativeCommit;payload=@{file='riverline-independent.exe';bytes=(Get-Item $engineFile).Length;sha256=(Get-FileHash $engineFile).Hash.ToLower()}}|ConvertTo-Json -Compress
$manifestFile=Join-Path $engine 'independent-solver-manifest.json';[IO.File]::WriteAllText($manifestFile,$manifest,[Text.UTF8Encoding]::new($false))
}else{
  function Get-CpuFileProof($path){
    @{bytes=(Get-Item -LiteralPath $path).Length;sha256=(Get-FileHash -LiteralPath $path).Hash.ToLowerInvariant()}
  }
  $engineFile=Join-Path $engine 'riverline-solver.exe'
  $queryFile=Join-Path $engine 'query-session.exe'
  Copy-Item -LiteralPath $nativePath -Destination $engineFile
  Copy-Item -LiteralPath $queryPath -Destination $queryFile
  $archive='postflop-source.zip'
  $src=Join-Path $engine $archive
  git -C $project archive --format=zip "--output=$src" $ExpectedProductCommit -- engines/postflop components.lock.json scripts/solver-tool.mjs
  if($LASTEXITCODE){throw 'Missing CPU snapshot sources'}
  $manifestFile=Join-Path $engine 'solver-manifest.json'
  $manifest=@{
    schema='riverline-solver-distribution/1';target='x86_64-pc-windows-msvc';cpuOnly=$true
    solverCommit=$ExpectedNativeCommit;upstreamCommit='9d1509fe5077d019825f833eed04b16d342dfda1'
    engineProtocol='riverline-engine/1';queryProtocol='riverline-query/1'
    files=@{'riverline-solver.exe'=(Get-CpuFileProof $engineFile);'query-session.exe'=(Get-CpuFileProof $queryFile)}
    correspondingSource=((Get-CpuFileProof $src)+@{file=$archive})
  }|ConvertTo-Json -Depth 5 -Compress
  [IO.File]::WriteAllText($manifestFile,$manifest,[Text.UTF8Encoding]::new($false))
}
$hash=(Get-FileHash $manifestFile).Hash.ToLower()
$pin=Join-Path $root 'BuildPin.cs'
[IO.File]::WriteAllText($pin,('internal static class DesktopBuildPin { public const string SourceCommit="'+$ExpectedNativeCommit+'"; public const string ManifestSha256="'+$hash+'"; }'),[Text.UTF8Encoding]::new($false))
Push-Location $project
try{
  npm run build
  if($LASTEXITCODE){throw 'Product build failed'}
  $starter=Join-Path $payload 'starter'
  node --import tsx desktop/build-starter-reference.mjs $engine $starter
  if($LASTEXITCODE){throw 'Starter reference generation failed'}
  $browserEnv=@{
    RIVERLINE_TEST_PARALLEL_ROOT=$(if(!$IndependentCpu){$engine}else{''})
    RIVERLINE_TEST_INDEPENDENT_EXE=$nativePath
    RIVERLINE_TEST_INDEPENDENT_COMMIT=$ExpectedNativeCommit
    RIVERLINE_TEST_CHROMIUM=(Resolve-Path -LiteralPath $ChromiumExe).Path
    RIVERLINE_TEST_STARTER=$starter
    RIVERLINE_BASELINE_QA_SCREENSHOTS=(Join-Path $root 'ui-review')
  }
  $saved=@{}
  try {
    foreach($key in $browserEnv.Keys){
      $saved[$key]=[Environment]::GetEnvironmentVariable($key,'Process')
      [Environment]::SetEnvironmentVariable($key,$browserEnv[$key],'Process')
    }
    node --import tsx --test tests/solver/independent-original-workbench.smoke.test.mjs
    if($LASTEXITCODE -or !(Test-Path -LiteralPath "$root\ui-review\research.png") -or
        !(Test-Path -LiteralPath "$root\ui-review\practice.png")){
      throw 'Research/practice browser acceptance failed'
    }
  }finally{
    foreach($key in $saved.Keys){ [Environment]::SetEnvironmentVariable($key,$saved[$key],'Process') }
  }
  $workerArgs=@()
  if($ResidentSolverSource){$workerArgs=@('--resident-source',(Resolve-Path -LiteralPath $ResidentSolverSource).Path)}
  elseif($StudySolverSource){$workerArgs=@('--study-source',(Resolve-Path -LiteralPath $StudySolverSource).Path)}
  node desktop/build-cpu-assets.mjs $payload --original-product @workerArgs
  if($LASTEXITCODE){throw 'Independent runtime or notice packaging failed'}
  [IO.File]::WriteAllText((Join-Path $payload 'product-build.json'),
    ($baseline | ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
  $finalBaseline=Assert-ProductBaseline
  if($finalBaseline.productCommit -cne $baseline.productCommit -or $finalBaseline.productSrcTree -cne $baseline.productSrcTree){
    throw 'Product baseline changed during packaging'
  }
}finally{Pop-Location}
$icon=Join-Path $root 'AskSolver.ico'
node (Join-Path $PSScriptRoot 'build-brand-icon.mjs') $icon (Resolve-Path -LiteralPath $ChromiumExe).Path
if($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $icon -PathType Leaf)){throw 'Native brand icon generation failed'}
$desktop=Join-Path $payload 'AskSolver-Workbench.exe'
$defines=if($IndependentCpu){@('/define:RIVERLINE_PRODUCT')}else{@('/define:RIVERLINE_PRODUCT,RIVERLINE_PARALLEL_CPU')}
& $csc @defines /nologo /target:winexe /platform:x64 "/win32icon:$icon" "/out:$desktop" "/reference:$core" "/reference:$win" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll (Join-Path $PSScriptRoot 'StartupCover.cs') (Join-Path $PSScriptRoot 'IndependentCpuDesktop.cs') $pin
if($LASTEXITCODE){throw 'Native desktop compile failed'}
$zip=Join-Path $root 'Riverline.CpuPayload.zip'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($payload,$zip,[IO.Compression.CompressionLevel]::Optimal,$false)
$zipHash=(Get-FileHash $zip).Hash.ToLower()
$zipPin=Join-Path $root 'PayloadPin.cs'; [IO.File]::WriteAllText($zipPin,('internal static class DesktopPayloadPin { public const string Sha256="'+$zipHash+'"; }'),[Text.UTF8Encoding]::new($false))
$candidate=Join-Path $root 'AskSolver-Win64-ReleaseCandidate.exe'
& $csc @defines /nologo /target:winexe /platform:x64 "/win32icon:$icon" "/out:$candidate" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll "/resource:$zip,Riverline.CpuPayload.zip" (Join-Path $PSScriptRoot 'StartupCover.cs') (Join-Path $PSScriptRoot 'IndependentCpuBootstrap.cs') $zipPin
if($LASTEXITCODE){throw 'One-file candidate compile failed'}
$report=[ordered]@{mode="original-hu";source=$baseline.productCommit;productSrcTree=$baseline.productSrcTree;brandIconSha256=(Get-FileHash $icon).Hash.ToLower();starterManifestSha256=(Get-FileHash (Join-Path $payload "starter/starter-files.json")).Hash.ToLower();nativeCommit=$ExpectedNativeCommit;nativeSha256=(Get-FileHash $engineFile).Hash.ToLower();manifestSha256=$hash;zipSha256=$zipHash;candidateSha256=(Get-FileHash $candidate).Hash.ToLower();bytes=(Get-Item $candidate).Length;webview2OfflineSha256=(Get-FileHash $OfflineWebViewInstaller).Hash.ToLower();nodeSha256=(Get-FileHash $node).Hash.ToLower()}
if(!$IndependentCpu){
  $report["cpuBackend"]='parallel-postflop'
  $report["querySha256"]=(Get-FileHash -LiteralPath $queryFile).Hash.ToLowerInvariant()
  $report["upstreamCommit"]='9d1509fe5077d019825f833eed04b16d342dfda1'
}
if($ResidentSolverSource){
  $gpuManifest=Join-Path $payload "gpu/resident-manifest.json"
  $gpu=Get-Content -LiteralPath $gpuManifest -Raw|ConvertFrom-Json
  $report["gpuSourceCommit"]=$gpu.sourceCommit
  $report["gpuBuildSha256"]=$gpu.buildSha256
  $report["gpuManifestSha256"]=(Get-FileHash $gpuManifest).Hash.ToLower()
}
$report|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $root 'build-provenance.json') -Encoding utf8
$report|ConvertTo-Json
