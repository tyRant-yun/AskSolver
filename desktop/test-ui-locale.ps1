# Real renderer + packaged runtime, no solve, model request, signed update, or modification to a live installation.
# Input is an existing trusted release staging area. Only its native assets/pin and WebView runtime libraries are reused.
param([Parameter(Mandatory=$true)][string]$BaseStage, [string]$EvidenceDirectory)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot/..").Path
$stage = (Resolve-Path -LiteralPath $BaseStage).Path
$base = Join-Path $stage 'payload'
$artifacts = Join-Path $repo '.artifacts/desktop-locale'
New-Item -ItemType Directory -Force -Path $artifacts | Out-Null
$trial = Join-Path $artifacts ([Guid]::NewGuid().ToString('N'))
$a = Join-Path $trial 'install-a'
$b = Join-Path $trial 'install-b'
if (!$EvidenceDirectory) { $EvidenceDirectory = Join-Path $trial 'evidence' }
New-Item -ItemType Directory -Path $a | Out-Null
Push-Location $repo
try {
  node desktop/build-cpu-assets.mjs $a --original-product
  if ($LASTEXITCODE) { throw 'Desktop product runtime build failed' }
  foreach ($file in 'node.exe','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll') {
    Copy-Item -LiteralPath (Join-Path $base $file) -Destination $a
  }
  Copy-Item -LiteralPath (Join-Path $base 'native') -Destination $a -Recurse
  $csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
  # Noncompact QA host: uses the public product entry, stable QA home and rotating loopback ports,
  # without the global live compact-app mutex or automatic update traffic.
  # Isolate OS language tests to this QA thread, never change Windows or the user's profile.
  $entry = Join-Path $trial 'QaEntry.cs'
  [IO.File]::WriteAllText($entry, @"
internal static class LocaleQaEntry {
  [System.STAThread] private static void Main() {
    string name = System.Environment.GetEnvironmentVariable("ASKSOLVER_QA_DISPLAY_LANGUAGE");
    if (!string.IsNullOrEmpty(name))
      System.Threading.Thread.CurrentThread.CurrentUICulture = System.Globalization.CultureInfo.GetCultureInfo(name);
    typeof(IndependentCpuDesktop).GetMethod("Main", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static).Invoke(null, null);
  }
}
"@)
  & $csc /main:LocaleQaEntry /nologo /codepage:65001 /define:RIVERLINE_PRODUCT,RIVERLINE_PARALLEL_CPU,RIVERLINE_QA /platform:x64 /target:winexe `
    "/out:$a\AskSolver-Locale-QA.exe" "/reference:$a\Microsoft.Web.WebView2.Core.dll" "/reference:$a\Microsoft.Web.WebView2.WinForms.dll" `
    /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll `
    (Join-Path $PSScriptRoot 'StartupCover.cs') (Join-Path $PSScriptRoot 'IndependentCpuDesktop.cs') (Join-Path $stage 'BuildPin.cs') $entry
  if ($LASTEXITCODE) { throw 'QA host compilation failed' }
  Copy-Item -LiteralPath $a -Destination $b -Recurse
  node scripts/smoke-desktop-locale.mjs "$a/AskSolver-Locale-QA.exe" "$b/AskSolver-Locale-QA.exe" $EvidenceDirectory
  if ($LASTEXITCODE) { throw 'WebView2 locale gate failed' }
} finally {
  Pop-Location
  foreach ($folder in $a,$b) {
    if (Test-Path -LiteralPath $folder) {
      $resolved = (Resolve-Path -LiteralPath $folder).Path
      $root = (Resolve-Path -LiteralPath $trial).Path.TrimEnd('\') + '\'
      if (!$resolved.StartsWith($root,[StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected QA folder; not removing' }
      Remove-Item -LiteralPath $resolved -Recurse -Force
    }
  }
}
