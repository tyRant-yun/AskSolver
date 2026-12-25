# Run only when sealed staging/packaging code changes. Pure file-name contracts.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'sealed-file-policy.ps1')
Assert-SealedFileSet @('compact/python/python.exe','compact/python/pokerkit/__init__.py','path/copycode.py','pkg/pycache-helper.py')
foreach($name in 'compact/python/pokerkit/__pycache__/a.cpython-314.pyc','compact\solver\__PYCACHE__\artifact','import.pyc','legacy.PYO'){
 $matched=$false
 try{Assert-SealedFileSet @($name)}catch{$matched=$_.Exception.Message.StartsWith('SEALED_STAGE_RUNTIME_CACHE:')}
 if(!$matched){throw "Expected refusal: $name"}
}
'PASS: sealed stage accepts shipped source and rejects generated Python cache paths (both path styles).'
