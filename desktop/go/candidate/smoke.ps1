#requires -Version 7.4
param([Parameter(Mandatory)][string]$Output)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$Output=(Resolve-Path -LiteralPath $Output).Path
$local=Join-Path $Output ('合成-'+[guid]::NewGuid().ToString('N').Substring(0,6))
$desktop=Join-Path $local 'AskSolver\DesktopV1'
$data=Join-Path $desktop 'data'
if (Test-Path -LiteralPath $local) { throw 'Use a fresh isolated profile' }
if (!(Test-Path "$Output/test-public.pem")) { throw 'Only run the rehearsal' }
New-Item -ItemType Directory -Path $data | Out-Null
New-Item -ItemType Directory -Path "$desktop/updates" | Out-Null
New-Item -ItemType File -Path "$desktop/updates/manual" | Out-Null
$preferences='{"schema":"asksolver.notices.preferences/2","enabled":false,"remoteEstablished":false,"read":{},"localRead":[]}'
[IO.File]::WriteAllText("$data/notices.local.v2.json",$preferences)
$zip=(Get-FileHash -LiteralPath "$Output/release/AskSolver-desktop-win-x64.zip").Hash.ToLowerInvariant()
$app=Join-Path $desktop "versions\$zip\app"
$windowExe=Join-Path $app 'window\AskSolverWindow.exe'
$ticket=[IO.File]::ReadAllText("$Output/release/AskSolver-desktop-win-x64.ticket")

# Read the installed workbench through Windows accessibility. Mount acknowledgement
# alone cannot show whether a user can interact with it, or reveal relative writes
# from COM initialization under the window's private environment.
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
function Wait-StudyLink([IntPtr]$Handle) {
  $windowRoot=[System.Windows.Automation.AutomationElement]::FromHandle($Handle)
  $links=[System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Hyperlink)
  $wait=[Diagnostics.Stopwatch]::StartNew()
  do {
    foreach ($link in $windowRoot.FindAll([System.Windows.Automation.TreeScope]::Descendants,$links)) {
      $item=$link.Current
      if ($item.Name -cin '研究','Study' -and $item.IsEnabled -and !$item.IsOffscreen -and
          $item.BoundingRectangle.Width -gt 0 -and $item.BoundingRectangle.Height -gt 0) { return }
    }
    Start-Sleep -Milliseconds 40
  } while ($wait.ElapsedMilliseconds -lt 10000)
  throw 'No actionable Study link in installed window'
}

function Assert-InstalledInventory {
  $archive=[IO.Compression.ZipFile]::OpenRead("$Output/release/AskSolver-desktop-win-x64.zip")
  try {
    $expected=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach ($item in $archive.Entries) {
      if (!$expected.Add($item.FullName)) { throw 'Duplicate ZIP entry' }
    }
    foreach ($item in Get-ChildItem -LiteralPath $app -Recurse -Force) {
      $name=[IO.Path]::GetRelativePath($app,$item.FullName).Replace('\','/')
      if ($item.PSIsContainer) { $name+='/' }
      if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or !$expected.Remove($name)) {
        throw "Unexpected installed entry: $name"
      }
    }
    if ($expected.Count) { throw 'Missing installed entries' }
  } finally { $archive.Dispose() }
}

function Get-ProductProcesses {
  Get-Process -Name AskSolver,AskSolverWindow,node -ErrorAction Ignore |
    Where-Object { $_.Path -and $_.Path.StartsWith("$app\",[StringComparison]::OrdinalIgnoreCase) }
}
function Test-Launch([string]$Exe,[bool]$First) {
  $info=[Diagnostics.ProcessStartInfo]::new()
  $info.UseShellExecute=$false
  $info.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden
  $info.FileName=$Exe
  $info.WorkingDirectory=Split-Path -Parent $Exe
  $info.Environment.Clear()
  $info.Environment['SystemRoot']=$env:SystemRoot
  foreach ($key in 'LOCALAPPDATA','USERPROFILE','APPDATA','TEMP','TMP') { $info.Environment[$key]=$local }
  $timer=[Diagnostics.Stopwatch]::StartNew()
  $process=[Diagnostics.Process]::Start($info)
  $window=$null
  $report=[ordered]@{ first=$First }
  try {
    do {
      if ($process.HasExited) { throw "Early launcher exit $($process.ExitCode)" }
      $process.Refresh()
      if ($process.MainWindowHandle -ne 0 -and !$report.launcherNoticeMs) { $report.launcherNoticeMs=$timer.ElapsedMilliseconds }
      $running=@(Get-ProductProcesses)
      $hostApp=$running | Where-Object Path -eq "$app\AskSolver.exe"
      if ($hostApp -and $hostApp.MainWindowHandle -ne 0 -and !$report.hostNoticeMs) {
        $report.hostNoticeMs=$timer.ElapsedMilliseconds
      }
      $window=$running | Where-Object { $_.Path -eq $windowExe -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
      if ($window -and !$report.windowMs) { $report.windowMs=$timer.ElapsedMilliseconds }
      if ($window -and $report.hostNoticeMs -and $hostApp -and $hostApp.MainWindowHandle -eq 0) {
        $state=Get-Content -LiteralPath "$desktop/desktop.json" -Raw | ConvertFrom-Json
        if ($state.Active -ceq $ticket -and !$state.Retry) { break }
      }
      if ($timer.ElapsedMilliseconds -gt 75000) { throw "Activation timed out: $($report|ConvertTo-Json -Compress)" }
      Start-Sleep -Milliseconds 45
    } while ($true)
    $report.readyMs=$timer.ElapsedMilliseconds
    Wait-StudyLink $window.MainWindowHandle
    $report.studyLinkMs=$timer.ElapsedMilliseconds
    $report.title=$window.MainWindowTitle
    $modules=$window.Modules.FileName
    foreach ($name in 'libcef.dll','AskSolverWindow.dll') {
      if ($modules -notcontains "$app\window\$name") { throw "Missing private $name" }
    }
    if ($running.Modules.ModuleName -match 'webview2') { throw 'Unexpected WebView2' }
    $profile=@(Get-ChildItem -LiteralPath $desktop -Directory -Filter '.browser-*')
    if ($profile.Count -ne 1 -or (Test-Path "$($profile[0].FullName)/DevToolsActivePort")) { throw 'Unexpected profile' }
    $report.processCount=$running.Count+1
    $report.privateMiB=[math]::Round((($running | Measure-Object PrivateMemorySize64 -Sum).Sum+$process.PrivateMemorySize64)/1MB,1)
    $report.cef=$true
    while (!(Test-Path "$data/hands.sqlite") -and $timer.ElapsedMilliseconds -lt $report.readyMs+5000) {
      Start-Sleep -Milliseconds 30
    }
    if (!(Test-Path "$data/hands.sqlite") -or (Test-Path "$data/research-v1.json")) { throw 'Unexpected workspace' }
    $before=$timer.ElapsedMilliseconds
    if (!$window.CloseMainWindow() -or !$process.WaitForExit(15000) -or $process.ExitCode -ne 0) { throw 'Close failed' }
    $report.closeMs=$timer.ElapsedMilliseconds-$before
    if ((Get-ProductProcesses) -or (Test-Path $profile[0].FullName)) { throw 'Leaked process or profile' }
    Assert-InstalledInventory
    $report.installedNamesMatch=$true
    $report
  } finally {
    if (!$process.HasExited) {
      if ($window -and !$window.HasExited) { [void]$window.CloseMainWindow() }
      if (!$process.WaitForExit(5000)) { $process.Kill($true) }
    }
    $process.Dispose()
  }
}
$version=(Get-Content -Raw -LiteralPath "$PSScriptRoot/../../../package.json" | ConvertFrom-Json).version
$first=Test-Launch "$Output\release\AskSolver-$version-win-x64.exe" $true
$again=Test-Launch "$desktop\AskSolver.exe" $false
$oldHome=$env:ASKSOLVER_HOME
$env:ASKSOLVER_HOME=$app
try {
  if ((& "$app/skills/asksolver-research/scripts/Find-AskSolver.ps1") -ne $app) { throw 'Skill discovery' }
} finally { $env:ASKSOLVER_HOME=$oldHome }
@($first,$again) | ConvertTo-Json | Tee-Object -FilePath "$Output/smoke.json"
& "$app/node.exe" "$PSScriptRoot/service.mjs" $app $Output | Tee-Object -FilePath "$Output/service.json"
