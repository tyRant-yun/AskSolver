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
  # Historical Study pins do not yet contain the native-width source adapter.
  $optionalModule=git -C $solver ls-tree --name-only $studyCommit -- study/frozen_policy.py
  if($LASTEXITCODE){throw 'Cannot inspect pinned optional CPU module'}
  if($optionalModule -ceq 'study/frozen_policy.py'){$modules+= 'frozen_policy'}
  # Durable frozen-source target contract is an all-or-nothing staged capability.
  $targetModules=@('study/frozen_source.py','study/storage_target.py','study/cpu_frozen.py')
  $targetPaths=@(git -C $solver ls-tree --name-only $studyCommit -- $targetModules)
  if($LASTEXITCODE){throw 'Cannot inspect storage target modules'}
  if($targetPaths.Count -notin @(0,$targetModules.Count)){throw 'Incomplete frozen source target contract'}
  if($targetPaths.Count){
    if($commit -cne $studyCommit){throw 'Storage targets require matching CPU and Study source pins'}
    $modules+= @('frozen_source','storage_target','cpu_frozen')
  }
  # The policy producer and lazy evaluators form one verified staged closure.
  $policyModules=@('study/policy_archive.py','study/policy_view.py','study/policy_views.py')
  $policyPaths=@(git -C $solver ls-tree --name-only $studyCommit -- $policyModules)
  if($LASTEXITCODE){throw 'Cannot inspect pinned policy archive modules'}
  if($policyPaths.Count -notin @(0,$policyModules.Count)){throw 'Incomplete pinned policy archive reader'}
  $hybridModules=@('study/policy_equity.py','study/policy_hybrid.py')
  $hybridPaths=@(git -C $solver ls-tree --name-only $studyCommit -- $hybridModules)
  if($LASTEXITCODE -or $hybridPaths.Count -notin @(0,$hybridModules.Count)){throw 'Incomplete pinned policy evaluation modules'}
  if($hybridPaths.Count){
    if(!$policyPaths.Count -or $studyCommit -cne $commit){throw 'Policy evaluation requires matching pinned policy Core'}
    $modules+= @('policy_equity','policy_hybrid')
  }
  $lockModules=@('study/policy_lock.py','study/policy_lock_cli.py','study/policy_window.py','study/policy_window_view.py')
  $lockPaths=@(git -C $solver ls-tree --name-only $studyCommit -- $lockModules)
  if($LASTEXITCODE -or $lockPaths.Count -notin @(0,$lockModules.Count)){throw 'Incomplete policy window module closure'}
  if($lockPaths.Count){
    if(!$policyPaths.Count -or $studyCommit -cne $commit){throw 'Policy window requires matching pinned policy Core'}
    $modules+= @('policy_lock','policy_lock_cli','policy_window','policy_window_view')
  }
  $rlpReaderModules=@()
  if($policyPaths.Count){
    $modules+= @('policy_archive','policy_view','policy_views')
    # CUDA-free verified RLP metadata/policy access; no worker, GPU training,
    # native packed research CLI or device DLL is enabled by this closure.
    $rlpReaderModules=@(@('reader','build','audit','resident_layout','e6m9','discount') | ForEach-Object {"cuda/worker/$_.py"})
  }
  $paths=@($modules | ForEach-Object {"study/$_.py"}) +
    @('study/stream_eval.cpp','study/policy_codec.hpp','cuda/worker/game.py','cuda/worker/native.cpp') + $rlpReaderModules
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
from contextlib import redirect_stdout
from io import StringIO
import subprocess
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

if (root / 'solver/study/policy_archive.py').is_file():
    from study import policy_archive, policy_view, policy_views, rlp
    if not callable(policy_archive.open_policy) or not callable(policy_views.metric_query):
        raise RuntimeError('Policy archive research host contract mismatch')
    # This imports the exact packaged CPU-side reader without opening an archive,
    # invoking a compiler, starting the CUDA worker, or touching device state.
    rlp._reader(None)

native = candidate.manifest(root / 'compact-cpu.exe')
if (native['sourceCommit'] != sys.argv[2] or native['protocol'] != 'compact-study/2'
        or native['streets'] != ['flop', 'turn', 'river'] or native['frame'] != 'riverline-current/2'):
    raise RuntimeError('Compact handshake mismatch')
library = Path(_library()._name)
if library.with_suffix('.sha256').read_text() != native['evaluatorSha256']:
    raise RuntimeError('Study evaluator stamp mismatch')

# Optional contracts require both adapter and worker from the same pinned
# source. Never advertise a new feature on the historically split pins.
def candidate_help():
    original = sys.argv
    output = StringIO()
    try:
        sys.argv = ["candidate", "--help"]
        with redirect_stdout(output):
            try:
                candidate.main()
            except SystemExit as exc:
                if exc.code != 0:
                    raise RuntimeError("Compact candidate help failed")
    finally:
        sys.argv = original
    return output.getvalue()

def probe(flag, expected):
    reply = subprocess.run([root / 'compact-cpu.exe', flag], capture_output=True,
                           check=False, timeout=10)
    return reply.returncode == 0 and reply.stdout.decode('ascii').strip() == expected

options = {}
if sys.argv[2] == sys.argv[3]:
    help_text = candidate_help()
    if "--native-export" in help_text:
        if ("study/frozen_policy.py" not in native['sources'] or not probe(
            "--describe-packed-v1",
            f"compact-study-packed/1 source={sys.argv[2]} average=physical-average-native/1 rounds=1000 bits=8,16,32 streets=3,4,5")):
            raise RuntimeError("Compact native freeze capability mismatch")
        options.update(nativeFreeze="physical-average-native/1",
                       frozenPolicySha256=native['sources']['study/frozen_policy.py'])
    if "--quality-cadence" in help_text and "--quality-max-gap" in help_text:
        if not probe("--describe-cadence",
            "compact-quality-cadence/1 profiles=no-target,fixed-target,adaptive-v1 adaptive-max-gap=1000"):
            raise RuntimeError("Compact adaptive cadence capability mismatch")
        options["adaptiveCadence"] = "compact-quality-cadence/1"
    if options:
        options.update(candidateSha256=native['sources']['study/candidate.py'],
                       executableSha256=native['executableSha256'],
                       evaluatorFile=native['evaluatorFile'],
                       evaluatorSha256=native['evaluatorSha256'])
storage_targets = None
if (root / 'solver/study/storage_target.py').is_file():
    if sys.argv[2] != sys.argv[3] or not callable(getattr(candidate,'storage_capabilities',None)):
        raise RuntimeError("Missing pinned storage capability probe")
    cap = candidate.storage_capabilities(root / 'compact-cpu.exe', sys.argv[2])
    profiles = ['s3-valued-full/1','s3-valued-standard/1','s3-valued-compact/1','policy-lossless-1']
    if (cap.get('protocol') != 'asksolver-storage-target/1'
            or cap.get('frozenSourceProtocol') != 'asksolver-frozen-policy-source/1'
            or cap.get('freezeRecovery') != 'asksolver-cpu-frozen-recovery/1'
            or cap.get('sourceCommit') != sys.argv[2]
            or cap.get('storageTargetProfiles') != profiles
            or cap.get('sourceEncodings') != ['physical-average/2'] + (['physical-average-native/1'] if options.get('nativeFreeze') else [])
            or any(cap.get(k) != native[k] for k in ('executableSha256','evaluatorSha256','evaluatorFile','sources'))):
        raise RuntimeError("Storage target capability probe mismatch")
    inventory = {}
    def bind(path, expected):
        actual = path.resolve()
        if not actual.is_relative_to(root.resolve()) or not actual.is_file():
            raise RuntimeError("Invalid storage target dependency")
        with actual.open('rb') as fp:
            digest = file_digest(fp,'sha256').hexdigest()
        if digest != expected:
            raise RuntimeError("Storage target dependency changed")
        inventory['compact/'+actual.relative_to(root.resolve()).as_posix()] = digest
    bind(root / 'compact-cpu.exe', cap['executableSha256'])
    for name,digest in cap['sources'].items():
        bind(root / 'solver' / name,digest)
    bind(root / 'solver' / 'target/study' / cap['evaluatorFile'],cap['evaluatorSha256'])
    required = ['compact/compact-cpu.exe','compact/solver/study/candidate.py',
                'compact/solver/study/cpu_frozen.py','compact/solver/study/frozen_source.py',
                'compact/solver/study/storage_target.py','compact/solver/study/policy_archive.py']
    if any(p not in inventory for p in required) or len(inventory) > 128:
        raise RuntimeError("Missing storage target dependency")
    policy_streets=cap.get('storagePolicyStreets',['flop'])
    if (not isinstance(policy_streets,list) or not policy_streets or len(policy_streets)!=len(set(policy_streets))
            or any(s not in ('flop','turn','river') for s in policy_streets)):
        raise RuntimeError("Invalid storage policy starting streets")
    storage_targets = dict(protocol='asksolver-storage-target/1',sourceCommit=sys.argv[2],
        buildSha256=cap['executableSha256'],profiles=profiles,policyStartStreets=policy_streets,
        files=[dict(path=p,sha256=h) for p,h in sorted(inventory.items())])
    evaluation_modules = ['policy_view.py','policy_views.py','policy_equity.py','policy_hybrid.py']
    hybrid_present = [(root / 'solver/study' / name).is_file() for name in evaluation_modules[-2:]]
    if any(hybrid_present):
        if not all(hybrid_present) or any('compact/solver/study/'+name not in inventory for name in evaluation_modules):
            raise RuntimeError('Missing pinned policy evaluator dependency')
        from study.policy_equity import equity_query
        from study.policy_hybrid import serve_hybrid
        if not callable(equity_query) or not callable(serve_hybrid):
            raise RuntimeError('Invalid policy evaluator entry points')
        storage_targets['policyEvaluationProtocol']='fixed-policy-hybrid/1'
files = []
for path in sorted(root.rglob('*')):
    if path.is_file():
        with path.open('rb') as fp:
            digest = file_digest(fp, 'sha256').hexdigest()
        files.append(dict(path=path.relative_to(root).as_posix(), bytes=path.stat().st_size, sha256=digest))
runtime = dict(python=sys.version.split()[0], numpy=numpy.__version__, zstandard=zstandard.__version__,
               pokerkit=version("pokerkit"))
payload = dict(schema='riverline-compact-trial/1', sourceCommit=sys.argv[2], studySourceCommit=sys.argv[3], runtime=runtime, files=files)
if options:
    payload['cpuOptions'] = options
if storage_targets:
    payload['storageTargets'] = storage_targets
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
