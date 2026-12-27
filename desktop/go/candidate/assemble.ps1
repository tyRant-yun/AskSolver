#requires -Version 7.4
param(
  [Parameter(Mandatory)][ValidateRange(1,999999999)][int]$Sequence,
  [Parameter(Mandatory)][string]$Node,
  [Parameter(Mandatory)][string]$Output,
  [Parameter(Mandatory)][string]$Commit,
  [Parameter(Mandatory)][string]$PublicKey
)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Set-Location (Resolve-Path "$PSScriptRoot/../../..")
if ((git rev-parse HEAD) -cne $Commit -or (git status --porcelain)) { throw 'Revision changed' }
$signed=Join-Path $Output 'signed'
$release=Join-Path $Output 'release'
$version=(Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version
& $Node desktop/desktop-release.mjs verify $PublicKey $signed $Sequence "v$version" $Commit
New-Item -ItemType Directory -Path $release | Out-Null
# Keep the four-file signed set immutable. The public list additionally covers the Skill.
$zip='AskSolver-desktop-win-x64.zip'
$skill="asksolver-research-$version.zip"
foreach ($name in "AskSolver-$version-win-x64.exe",$zip,'AskSolver-desktop-win-x64.ticket','AskSolver-desktop-win-x64.installers.ticket') {
  Copy-Item -LiteralPath "$signed/$name" -Destination $release
}
$tracked=@(git ls-files -- skills/asksolver-research)
if ($tracked -cnotcontains 'skills/asksolver-research/SKILL.md') { throw 'Missing Skill' }
[IO.Compression.ZipFile]::CreateFromDirectory("$Output/payload/skills/asksolver-research","$release/$skill",'Optimal',$true)
function Assert-Skill([string]$Path,[string]$Prefix) {
  $archive=[IO.Compression.ZipFile]::OpenRead($Path)
  try {
    $names=@($archive.Entries | Where-Object { $_.Name -and $_.FullName.StartsWith($Prefix) } | ForEach-Object FullName)
    $expected=@($tracked | ForEach-Object { $Prefix + $_.Substring('skills/'.Length) })
    if (Compare-Object $names $expected -CaseSensitive) { throw 'Unexpected Skill entries' }
    foreach ($file in $tracked) {
      $stream=$archive.GetEntry($Prefix + $file.Substring('skills/'.Length)).Open()
      try {
        if ((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath $file).Hash) { throw $file }
      } finally { $stream.Dispose() }
    }
  } finally { $archive.Dispose() }
}
Assert-Skill "$release/$zip" 'skills/'
Assert-Skill "$release/$skill" ''
$hash=(Get-FileHash -LiteralPath "$release/$skill").Hash.ToLowerInvariant()
$sums=[IO.File]::ReadAllText("$signed/SHA256.txt")+$hash+'  '+$skill+[char]10
[IO.File]::WriteAllText("$release/SHA256.txt",$sums)
& $Node "$PSScriptRoot/check-set.mjs" $release > "$Output/attachments.json"
Get-Content "$Output/attachments.json"
