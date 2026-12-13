param([string]$Checkout = 'clean',[string]$Native = 'C:\Users\Administrator\AppData\Local\Riverline\OriginalWorkbench\versions\73fb74985c839876b3a43700\native')
$ErrorActionPreference='Stop'
$root=Join-Path $PSScriptRoot '.work'
$project=Join-Path $root $Checkout
$commit='c294b2b38b0edd2fbb0f6ee6a6752762b8b18123'
$hash='7afce99fdf137d9b21f708dfbab5ac698abf62f9139fc698eb8c7e3a8f7082ea'
$source='3fb73c86061ff85bda589665ecad6be6ed77ad3b'
$pack=Join-Path $root 'desktop'
if((Get-FileHash "$Native/riverline-independent.exe").Hash -ne $hash){throw 'wrong CPU binary'}
$manifest=Get-Content "$Native/independent-solver-manifest.json" -Raw | ConvertFrom-Json
if($manifest.sourceCommit -ne $source -or $manifest.payload.sha256 -ne $hash){throw 'wrong manifest'}
Push-Location $project
try {
  if((git rev-parse HEAD) -ne $commit -or (git status --porcelain)){throw 'unexpected checkout'}
  if((Get-FileHash package-lock.json).Hash -ne (Get-FileHash E:\poker\poker_coach\package-lock.json).Hash){throw 'lock mismatch'}
  if(!(Test-Path node_modules)){New-Item -ItemType Junction -Path node_modules -Target E:\poker\poker_coach\node_modules | Out-Null}
  if(!(Test-Path $pack)){New-Item -ItemType Directory -Path $pack | Out-Null}
  if(!(Test-Path "$pack/native")){Copy-Item $Native "$pack/native" -Recurse}
  if(!(Test-Path "$pack/config")){Copy-Item config "$pack/config" -Recurse}
  node desktop/build-cpu-assets.mjs $pack --original-product
  if($LASTEXITCODE){throw 'product build failed'}
  if(!(Test-Path dist)){Copy-Item "$pack/dist" dist -Recurse}
  $identity=Get-Content "$pack/dist/build.json" -Raw | ConvertFrom-Json
  if($identity.productCommit -ne $commit -or $identity.dirty -ne $false -or $identity.uiTree -ne (git rev-parse HEAD:src)){throw 'build mismatch'}
  node --import tsx desktop/build-starter-reference.mjs "$pack/native" "$pack/starter"
  if($LASTEXITCODE){throw 'reference generation failed'}
  @{schema='riverline-independent-review-launch/1';profile='cpu-desktop';installRoot="$pack\native";pin=@{sourceCommit=$source;manifestSha256=(Get-FileHash "$pack/native/independent-solver-manifest.json").Hash.ToLower()}} | ConvertTo-Json | Set-Content "$root/launch.json" -Encoding utf8NoBOM
  Get-Content "$pack/dist/build.json","$pack/starter/reference-hu-v1.json"
} finally {Pop-Location}
