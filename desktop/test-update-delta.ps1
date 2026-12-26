# PowerShell 7 / Windows. Optional paired clean stages contain payload + BuildPin.cs.
# Keys, versions and user data are disposable, never a release or live installation.
param([string]$BeforeStage,[string]$AfterStage,[ValidateRange(0,1000)][int]$Mbps=0,[switch]$LargeFixture,[switch]$WebViewRecoveryOnly)
$ErrorActionPreference='Stop'
if ([bool]$BeforeStage -ne [bool]$AfterStage) {throw 'Provide both stages or neither'}
if ($BeforeStage -and $LargeFixture) {throw 'LargeFixture requires synthetic stages'}
$root=(Resolve-Path "$PSScriptRoot\..").Path
$test=Join-Path $root ('target/u-'+[guid]::NewGuid().ToString('N').Substring(0,12))
$null=New-Item -ItemType Directory -Path $test
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$prior=$env:RIVERLINE_UPDATE_TEST_HOME
function Invoke-Checked([string]$exe,[string[]]$items) {
  & $exe @items
  if ($LASTEXITCODE) {throw "$exe exited with $LASTEXITCODE"}
}
function Get-Digest([string]$file) { (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() }
try {
  $key=Join-Path $test 'key.pem'
  $pub=Join-Path $test 'public.pem'
  $rsa=[Security.Cryptography.RSA]::Create(3072)
  try {
    [IO.File]::WriteAllText($key,$rsa.ExportPkcs8PrivateKeyPem())
    [IO.File]::WriteAllText($pub,$rsa.ExportSubjectPublicKeyInfoPem())
  } finally { $rsa.Dispose() }
  $tool=Join-Path $PSScriptRoot 'update-release.mjs'
  $store=Join-Path $PSScriptRoot 'UpdateStore.cs'
  $delta=Join-Path $PSScriptRoot 'UpdateDelta.cs'
  $defines='/define:RIVERLINE_UPDATES,RIVERLINE_PRODUCT,RIVERLINE_COMPACT_TRIAL,RIVERLINE_PARALLEL_CPU,RIVERLINE_UPDATE_TEST'
  $common=@('/nologo','/codepage:65001','/platform:x64','/reference:System.Windows.Forms.dll','/reference:System.Web.Extensions.dll',$defines)
  $compression=if($LargeFixture){[IO.Compression.CompressionLevel]::NoCompression}else{[IO.Compression.CompressionLevel]::Optimal}
  foreach($i in 1,2) {
    $dir=Join-Path $test "build$i"
    $payload=Join-Path $dir 'payload'
    $null=New-Item -ItemType Directory -Path $payload
    $anchor=Join-Path $dir 'ReleasePin.cs'
    Invoke-Checked node @($tool,'anchor',$pub,$i,$anchor)
    if($BeforeStage) {
      $source=if($i -eq 1){$BeforeStage}else{$AfterStage}
      $inputDir=(Resolve-Path -LiteralPath (Join-Path $source 'payload')).Path
      foreach($item in Get-ChildItem -LiteralPath $inputDir -Force) {
        Copy-Item -LiteralPath $item.FullName -Destination $payload -Recurse
      }
      $ui=@('/target:winexe','/reference:System.Drawing.dll',"/reference:$payload\Microsoft.Web.WebView2.Core.dll",
        "/reference:$payload\Microsoft.Web.WebView2.WinForms.dll","/out:$payload\AskSolver-Workbench.exe",
        "$PSScriptRoot\DesktopUpdates.cs","$PSScriptRoot\StartupCover.cs","$PSScriptRoot\IndependentCpuDesktop.cs","$source\BuildPin.cs",$anchor)
      Invoke-Checked $csc ($common+$ui+@($store,$delta))
    } else {
      $bytes=[byte[]]::new(131072)
      [Random]::new(42).NextBytes($bytes)
      [IO.File]::WriteAllBytes("$payload/node.exe",$bytes)
      foreach($file in 'AskSolver-Workbench.exe','server.mjs','index.html','new.txt') {
        [IO.File]::WriteAllText("$payload/$file","fixture $i")
      }
      if($i -eq 1) { [IO.File]::WriteAllText("$payload/obsolete","deleted") }
      if($LargeFixture) {
        # Change one large stored entry so even the delta needs a nine-digit length.
        $file=[IO.File]::Create("$payload/large.bin")
        try { $file.SetLength(100000000); $file.WriteByte($i) } finally { $file.Dispose() }
      }
    }
    $zip=Join-Path $dir 'AskSolver-policy-win-x64.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($payload,$zip,$compression,$false)
    $binding=@{channel='asksolver/tyRant-yun/AskSolver/win-x64/policy/1';productVersion="0.0.$i";serial=$i;sha256=(Get-Digest $zip);anchor=(Get-Digest $anchor)}
    if($i -eq 1){
      $binding.productCommit='a'*40
      foreach($v in 'standard','offline'){
        $file=Join-Path $dir "AskSolver-$v.exe"
        [IO.File]::WriteAllText($file,$v)
        $binding[$v]=Get-Digest $file
      }
    }
    [IO.File]::WriteAllText("$zip.build.json",($binding|ConvertTo-Json -Compress))
    $sign=@($tool,'sign',$key,$i,"$test/release$i","v0.0.$i",$zip,$anchor)
    $history=Join-Path $test "history$i.json"
    if($i -eq 2) {
      [IO.File]::WriteAllText($history,(ConvertTo-Json -InputObject @(@{tag_name="v0.0.1";draft=$false;prerelease=$false;assets=@(@{name="AskSolver-policy-win-x64.zip";state="uploaded"},@{name="AskSolver-policy-win-x64.ticket";state="uploaded"})}) -Depth 4))
      $sign+=@("$test/release1","v0.0.1",$history)
    } else {
      $sign[1]='sign-first'
    }
    Invoke-Checked node $sign
  }
  Remove-Item -LiteralPath $key
  $base="$test/release1/AskSolver-policy-win-x64.zip"
  if($LargeFixture -and ((Get-Item $base).Length -lt 100000000 -or
      (Get-Item "$test/release2/AskSolver-policy-win-x64.delta").Length -lt 100000000)) {throw 'Expected large base and patch'}
  $pin=Join-Path $test 'BasePin.cs'
  [IO.File]::WriteAllText($pin,('internal static class DesktopPayloadPin { internal const string Sha256="'+(Get-Digest $base)+'"; }'))
  $runner=Join-Path $test 'test.exe'
  $testArgs=@('/target:exe',"/out:$runner",'/main:DeltaTest','/reference:System.Drawing.dll','/reference:System.IO.Compression.dll',
    "/resource:$base,Riverline.CpuPayload.zip",$pin,"$test\build1\ReleasePin.cs","$PSScriptRoot\UpdateBootstrap.cs",
    "$PSScriptRoot\StartupCover.cs","$PSScriptRoot\IndependentCpuBootstrap.cs","$PSScriptRoot\test-update-delta.cs")
  Invoke-Checked $csc ($common+$testArgs+@($store,$delta))
  $probe=if($BeforeStage){'probe'}else{'fixture'}
  foreach($mode in $(if($WebViewRecoveryOnly){ @('negative','webview-active') }else{ @('negative','active','full','delta','webview-active') })) {
    $env:RIVERLINE_UPDATE_TEST_HOME=Join-Path $test $mode
    Invoke-Checked $runner @("$test/release2",$mode,($Mbps*1000000),$probe)
  }
} finally {
  $env:RIVERLINE_UPDATE_TEST_HOME=$prior
  if ((Resolve-Path -LiteralPath $test).Path -eq $test -and
      (Split-Path $test) -eq (Join-Path $root 'target') -and !(Get-Item $test).LinkType) {
    Remove-Item -LiteralPath $test -Recurse -Force
  }
}
