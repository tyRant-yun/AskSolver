# Locate files only. The caller must verify the installation before running them.
$ErrorActionPreference = 'Stop'
function Test-AskSolverHome([string]$Directory) {
    if ($Directory -notmatch '^[a-z]:[\\/]') { return $false }
    $folder = Get-Item -LiteralPath $Directory -Force -ErrorAction SilentlyContinue
    if (!$folder -or !$folder.PSIsContainer) { return $false }
    for ($dir = $folder; $dir; $dir = $dir.Parent) {
        if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
    }
    foreach ($name in 'AskSolver.exe', 'research.cjs', 'node.exe', 'runtime.mjs') {
        $file = Get-Item -LiteralPath (Join-Path $folder.FullName $name) -Force -ErrorAction SilentlyContinue
        if (!$file -or $file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            return $false
        }
    }
    return $true
}

# Return only the checked product root. Never execute files from discovery.
if ($env:ASKSOLVER_HOME) {
    if (!(Test-AskSolverHome $env:ASKSOLVER_HOME)) { throw 'Check ASKSOLVER_HOME.' }
    return (Get-Item -LiteralPath $env:ASKSOLVER_HOME -Force).FullName
}

# The launcher lives in DesktopV1. Only the running, versioned app has the CLI.
$versions = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'AskSolver\DesktopV1\versions'
$running = @(Get-Process -Name AskSolver -ErrorAction SilentlyContinue |
    Where-Object { $_.Path } | ForEach-Object { [IO.Path]::GetDirectoryName($_.Path) } |
    Where-Object {
        $version = [IO.Path]::GetDirectoryName($_)
        [IO.Path]::GetFileName($_) -eq 'app' -and
        [IO.Path]::GetDirectoryName($version) -eq $versions -and
        [IO.Path]::GetFileName($version) -match '^[a-f0-9]{64}$' -and
        (Test-AskSolverHome $_)
    } | Sort-Object -Unique)
if ($running.Count -eq 1) { return $running[0] }
throw 'Start one verified AskSolver desktop or set ASKSOLVER_HOME to its verified app directory.'
