param(
  [Parameter(Mandatory=$true)][string]$SolverSource,
  [Parameter(Mandatory=$true)][string]$StageRoot,
  [string]$ArchiveDirectory
)
# Windows x64 build host: Git, Rust 1.85.1 MSVC, MinGW g++ and objdump.
# An optional offline archive directory contains the four original filenames below.
$ErrorActionPreference='Stop'
$commit=(Get-Content -Raw -LiteralPath "$PSScriptRoot/../contracts/solver/compact-worker.json" | ConvertFrom-Json).sourceCommit
if($commit -notmatch '^[0-9a-f]{40}$'){throw 'Invalid Compact CPU revision'}
# GPU publication also uses this shared reader; the CPU executable stays on its own pin.
$studyCommit=(Get-Content -Raw -LiteralPath "$PSScriptRoot/../contracts/solver/resident-worker.json" | ConvertFrom-Json).mainlineWorkerSource
if($studyCommit -notmatch '^[0-9a-f]{40}$'){throw 'Invalid shared Study revision'}
$solver=(Resolve-Path -LiteralPath $SolverSource).Path
if(![IO.Path]::IsPathRooted($StageRoot)){throw 'Provide an absolute staging path'}
$stage=[IO.Path]::GetFullPath($StageRoot)
if(Test-Path -LiteralPath $stage){throw 'Use a fresh staging directory'}
$null=New-Item -ItemType Directory -Path $stage
$work=(New-Item -ItemType Directory -Path (Join-Path $stage 'build')).FullName
$root=Join-Path $work 'compact'
$runtime=Join-Path $root 'python'
$python=Join-Path $runtime 'python.exe'
$exe=Join-Path $root 'compact-cpu.exe'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-PinnedArchive([string]$url,[string]$digest){
  $name=Split-Path -Leaf $url
  if($ArchiveDirectory){
    $file=(Resolve-Path -LiteralPath (Join-Path $ArchiveDirectory $name)).Path
  }else{
    $file=Join-Path $work $name
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $file
  }
  if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $digest){throw "Unexpected archive: $name"}
  return $file
}

$previous=@{}
foreach($key in 'RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','RIVERLINE_INDEPENDENT_SOURCE_COMMIT','PATH'){
  $previous[$key]=[Environment]::GetEnvironmentVariable($key)
}
try{
  $embed=Get-PinnedArchive 'https://www.python.org/ftp/python/3.14.3/python-3.14.3-embed-amd64.zip' 'ad4961a479dedbeb7c7d113253f8db1b1935586b73c27488712beec4f2c894e6'
  $numpy=Get-PinnedArchive 'https://files.pythonhosted.org/packages/fa/22/4cc31a62a6c7b74a8730e31a4274c5dc80e005751e277a2ce38e675e4923/numpy-2.4.4-cp314-cp314-win_amd64.whl' '715d1c092715954784bc79e1174fc2a90093dc4dc84ea15eb14dad8abdcdeb74'
  $zstd=Get-PinnedArchive 'https://files.pythonhosted.org/packages/3a/43/241f9615bcf8ba8903b3f0432da069e857fc4fd1783bd26183db53c4804b/zstandard-0.25.0-cp314-cp314-win_amd64.whl' 'c19bcdd826e95671065f8692b5a4aa95c52dc7a02a4c5a0cac46deb879a017a2'
  $rules=Get-PinnedArchive 'https://files.pythonhosted.org/packages/f2/0b/2dee0450dd4bcd373d049ec5abb169b5f5840262b5a81aa373125558a13d/pokerkit-0.7.8-py3-none-any.whl' 'e95fbe6b4aac97ac90511e622be6040fd26bbee082b29d64c633834bac1a1779'
  [IO.Compression.ZipFile]::ExtractToDirectory($embed,$runtime)
  # The stock python314._pth keeps both the standard library and wheels local.
  @'
import sys, zipfile
for wheel in sys.argv[2:]:
    with zipfile.ZipFile(wheel) as archive:
        for item in archive.namelist():
            if '/tests/' not in item and not item.endswith(('.pyi', '.lib')):
                archive.extract(item, sys.argv[1])
'@ | & $python -I -B - $runtime $numpy $zstd $rules
  if($LASTEXITCODE){throw 'Python wheel extraction failed'}

  # Compile the exact Git objects, independent of the checkout and its build cache.
  $native=Join-Path $work 'native.zip'
  git -C $solver archive --format=zip -o $native $commit -- src
  if($LASTEXITCODE){throw 'Missing pinned CPU sources'}
  [IO.Compression.ZipFile]::ExtractToDirectory($native,$work)
  $target=Join-Path $work 'target'
  $env:RIVERLINE_INDEPENDENT_SOURCE_COMMIT=$commit
  $env:CARGO_ENCODED_RUSTFLAGS=$null
  $env:RUSTFLAGS='-C target-feature=+crt-static -C target-cpu=x86-64'
  cargo +1.85.1 build --manifest-path (Join-Path $work 'src/cpu/Cargo.toml') --offline --locked --release --features compact-cpu --bin compact-cpu --target-dir $target
  if($LASTEXITCODE){throw 'Compact CPU build failed'}
  Copy-Item -LiteralPath (Join-Path $target 'release/compact-cpu.exe') -Destination $exe
  $imports=objdump -p $exe | Select-String 'DLL Name'
  if($LASTEXITCODE -or !$imports -or ($imports -match 'VCRUNTIME|MSVCP|api-ms-win-crt')){throw 'Static CRT check failed'}

  $modules='evaluate','locks','solve','__init__','analysis','archive','audit_s3','average','blocks','candidate','capacity','cards','codec','compact','decoded','remaining',
           'inspection','model','parallel_full','physical','public_tree','replay','reports','rlp','storage','store','stream',
           'stream_eval','stream_reader','system_zstd','view'
  $paths=@($modules | ForEach-Object {"study/$_.py"}) +
    @('study/stream_eval.cpp','study/policy_codec.hpp','cuda/worker/game.py','cuda/worker/native.cpp')
  $adapter=Join-Path $work 'adapter.zip'
  git -C $solver archive --format=zip -o $adapter $studyCommit -- $paths
  if($LASTEXITCODE){throw 'Missing pinned Study sources'}
  $source=Join-Path $root 'solver'
  [IO.Compression.ZipFile]::ExtractToDirectory($adapter,$source)
  Copy-Item -LiteralPath "$PSScriptRoot/research_lock.py" -Destination $source
  & $python -I -B -c 'import sys; sys.path.insert(0,sys.argv[1]); from study.stream_eval import _library; _library()' $source
  if($LASTEXITCODE){throw 'Study host evaluator build failed'}

  # Exercise the external-script entry point with no compiler or system Python.
  $env:PATH=Join-Path $env:SystemRoot 'System32'
  $check=Join-Path $work 'verify.py'
  @'
from hashlib import file_digest
import json
from pathlib import Path
import sys
import numpy, zstandard
from importlib.metadata import version
from pokerkit import Automation, Mode, NoLimitTexasHoldem

root = Path(sys.argv[1])
sys.path.insert(0, str(root / 'solver'))
from study import archive, compact, candidate
import research_lock
from study.stream_eval import _library

native = candidate.manifest(root / 'compact-cpu.exe')
if (native['sourceCommit'] != sys.argv[2] or native['protocol'] != 'compact-study/2'
        or native['streets'] != ['flop', 'turn', 'river'] or native['frame'] != 'riverline-current/2'):
    raise RuntimeError('Compact handshake mismatch')
library = Path(_library()._name)
if library.with_suffix('.sha256').read_text() != native['evaluatorSha256']:
    raise RuntimeError('Study evaluator stamp mismatch')
files = []
for path in sorted(root.rglob('*')):
    if path.is_file():
        with path.open('rb') as fp:
            digest = file_digest(fp, 'sha256').hexdigest()
        files.append(dict(path=path.relative_to(root).as_posix(), bytes=path.stat().st_size, sha256=digest))
runtime = dict(python=sys.version.split()[0], numpy=numpy.__version__, zstandard=zstandard.__version__,
               pokerkit=version("pokerkit"))
payload = dict(schema='riverline-compact-trial/1', sourceCommit=sys.argv[2], studySourceCommit=sys.argv[3], runtime=runtime, files=files)
(root / 'manifest.json').write_bytes(json.dumps(payload, indent=2).encode('utf-8'))
'@ | Set-Content -LiteralPath $check -Encoding Ascii
  & $python -I -B $check $root $commit $studyCommit
  if($LASTEXITCODE){throw 'Compact isolated runtime check failed'}
  $output=Join-Path $stage 'compact'
  [IO.Directory]::Move($root,$output)
  (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $output 'manifest.json')).Hash.ToLowerInvariant()
}finally{
  foreach($key in $previous.Keys){[Environment]::SetEnvironmentVariable($key,$previous[$key])}
  if((Resolve-Path -LiteralPath $work).Path -eq (Join-Path $stage 'build')){
    Remove-Item -LiteralPath $work -Force -Recurse
  }
}
