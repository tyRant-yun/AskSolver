# Locate files only. The caller must verify the installation before running them.
$ErrorActionPreference = 'Stop'
function Test-AskSolverHome([string]$Directory) {
    if ($Directory -notmatch '^[a-z]:[\\/]') { return $false }
    $folder = Get-Item -LiteralPath $Directory -Force -ErrorAction SilentlyContinue
    if (!$folder -or !$folder.PSIsContainer) { return $false }
    for ($dir = $folder; $dir; $dir = $dir.Parent) {
        if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
    }
    foreach ($name in 'research.cjs', 'node.exe') {
        $file = Get-Item -LiteralPath (Join-Path $folder.FullName $name) -Force -ErrorAction SilentlyContinue
        if (!$file -or $file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            return $false
        }
    }
    # An existing outer launcher may start the signed payload through its legacy name.
    foreach ($name in 'AskSolver-Workbench.exe', 'Riverline-CPU-Workbench.exe') {
        $file = Get-Item -LiteralPath (Join-Path $folder.FullName $name) -Force -ErrorAction SilentlyContinue
        if ($file -and !$file.PSIsContainer -and !($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            return $true
        }
    }
    return $false
}
$configuredHome = $env:ASKSOLVER_HOME
if ($null -eq $configuredHome) { $configuredHome = $env:RIVERLINE_HOME }
if ($configuredHome) {
    if (!(Test-AskSolverHome $configuredHome)) { throw 'Check ASKSOLVER_HOME.' }
    return (Get-Item -LiteralPath $configuredHome -Force).FullName
}

# Both branded launchers and previous signed releases share this installation root.
# UpdateBootstrap.Prepare uses the first 24 hex digits of the verified payload hash.
$versions = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Riverline\CpuS3Trial\versions'
$running = @(Get-Process -Name AskSolver-Workbench,Riverline-CPU-Workbench -ErrorAction SilentlyContinue |
    Where-Object { $_.Path } | ForEach-Object { [IO.Path]::GetDirectoryName($_.Path) } |
    Where-Object {
        [IO.Path]::GetDirectoryName($_) -eq $versions -and
        [IO.Path]::GetFileName($_) -match '^[a-f0-9]{24}$' -and (Test-AskSolverHome $_)
    } | Sort-Object -Unique)
if ($running.Count -gt 1) { throw 'Multiple desktops. Set ASKSOLVER_HOME to the intended installation.' }
if ($running.Count -eq 1) { return $running[0] }
throw 'Start the verified AskSolver desktop or set ASKSOLVER_HOME to a trusted installation.'
