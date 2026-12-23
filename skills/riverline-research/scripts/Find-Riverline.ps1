# Locate files only. The caller must verify the installation before running them.
$ErrorActionPreference = 'Stop'
function Test-RiverlineHome([string]$Directory) {
    if ($Directory -notmatch '^[a-z]:[\\/]') { return $false }
    $folder = Get-Item -LiteralPath $Directory -Force -ErrorAction SilentlyContinue
    if (!$folder -or !$folder.PSIsContainer) { return $false }
    for ($dir = $folder; $dir; $dir = $dir.Parent) {
        if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
    }
    foreach ($name in 'Riverline-CPU-Workbench.exe', 'research.cjs', 'node.exe') {
        $file = Get-Item -LiteralPath (Join-Path $folder.FullName $name) -Force -ErrorAction SilentlyContinue
        if (!$file -or $file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            return $false
        }
    }
    return $true
}
if ($env:RIVERLINE_HOME) {
    if (!(Test-RiverlineHome $env:RIVERLINE_HOME)) { throw 'Check RIVERLINE_HOME.' }
    return (Get-Item -LiteralPath $env:RIVERLINE_HOME -Force).FullName
}

# UpdateBootstrap.Prepare uses the first 24 hex digits of the verified payload hash.
$versions = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Riverline\CpuS3Trial\versions'
$running = @(Get-Process -Name Riverline-CPU-Workbench -ErrorAction SilentlyContinue |
    Where-Object { $_.Path } | ForEach-Object { [IO.Path]::GetDirectoryName($_.Path) } |
    Where-Object {
        [IO.Path]::GetDirectoryName($_) -eq $versions -and
        [IO.Path]::GetFileName($_) -match '^[a-f0-9]{24}$' -and (Test-RiverlineHome $_)
    } | Sort-Object -Unique)
if ($running.Count -gt 1) { throw 'Multiple desktops. Set RIVERLINE_HOME to the intended installation.' }
if ($running.Count -eq 1) { return $running[0] }
throw 'Start the verified Riverline desktop or set RIVERLINE_HOME to a trusted installation.'
