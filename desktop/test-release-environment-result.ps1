$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'release-environment-result.ps1')
$ready="DETECTED 159.0.1.55`nCREATED 159.0.1.55`nNAVIGATED"
$cases=@(
 @{name='loader exception even with classifiable phase';exitCode=2;trace='ERROR default-detection HRESULT=0x80131524 System.DllNotFoundException: loader';expected='UNKNOWN_ENVIRONMENT'},
 @{name='unknown type load';exitCode=3;trace='ERROR default-control HRESULT=0x80131522 System.TypeLoadException: sdk';expected='UNKNOWN_ENVIRONMENT'},
 @{name='actual compatible runtime exception with inner file-not-found';exitCode=2;trace='ERROR default-detection HRESULT=0x80131500 Microsoft.Web.WebView2.Core.WebView2RuntimeNotFoundException: missing ---> System.IO.FileNotFoundException: dependency';expected='BLOCKED_ENVIRONMENT'},
 @{name='PS5 extended string is malformed';exitCode=2;trace=@{value='ERROR default-detection HRESULT=0x80070005';PSPath='fixture'};expected='UNKNOWN_ENVIRONMENT'},
 @{name='complete actual observations';exitCode=0;trace=$ready;expected='READY_EXISTING_RUNTIME'},
 @{name='default version failure';exitCode=2;trace='ERROR default-detection HRESULT=0x80070002';expected='BLOCKED_ENVIRONMENT'},
 @{name='default create failure';exitCode=2;trace="DETECTED 159.0.1.55`nERROR default-create HRESULT=0x80070005";expected='BLOCKED_ENVIRONMENT'},
 @{name='no navigation';exitCode=0;trace='DETECTED 159.0.1.55';expected='UNKNOWN_ENVIRONMENT'},
 @{name='missing exit';exitCode=$null;trace=$ready;expected='UNKNOWN_ENVIRONMENT'},
 @{name='unexpected crash';exitCode=3;trace='ERROR probe compilation error';expected='UNKNOWN_ENVIRONMENT'},
 @{name='fake PASS';exitCode=0;trace='PASS';expected='UNKNOWN_ENVIRONMENT'},
 @{name='contradictory evidence';exitCode=2;trace="$ready`nERROR default-control HRESULT=0x80070005";expected='UNKNOWN_ENVIRONMENT'},
 @{name='out-of-order';exitCode=0;trace="CREATED 159.0.1.55`nDETECTED 159.0.1.55`nNAVIGATED";expected='UNKNOWN_ENVIRONMENT'}
)
foreach($case in $cases){
 $actual=Get-ReleaseEnvironmentResult $case.exitCode $case.trace
 if($actual -cne $case.expected){throw "$($case.name) returned $actual"}
 Write-Output "PASS $($case.name)"
}

# Under Windows PowerShell 5, the original Get-Content object may have extended metadata.
$f=Join-Path ([IO.Path]::GetTempPath()) ('asksolver-trace-'+[guid]::NewGuid().ToString('N')+'.txt')
try{
 [IO.File]::WriteAllText($f,'ERROR default-detection HRESULT=0x80070005')
 $value=(@{trace=[IO.File]::ReadAllText($f)}|ConvertTo-Json -Depth 4|ConvertFrom-Json).trace
 if($value -isnot [string] -or (Get-ReleaseEnvironmentResult 2 $value) -cne 'BLOCKED_ENVIRONMENT'){throw 'Guest trace is not a scalar after JSON serialization'}
 Write-Output 'PASS scalar trace serialization'
}finally{[IO.File]::Delete($f)}

# Test helper and authoritative packer must use the same three SDK component hashes.
$helper=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'release-webview-test-sdk.ps1'))
$packer=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'pack-compact-trial.ps1'))
foreach($n in 'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll'){
 $line="'"+[regex]::Escape($n)+"'='([0-9A-F]{64})'"
 $expected=[regex]::Match($packer,$line)
 $actual=[regex]::Match($helper,$line)
 if(!$actual.Success -or !$expected.Success -or $actual.Groups[1].Value -cne $expected.Groups[1].Value){throw "SDK test admission differs from release packer: $n"}
}
Write-Output 'PASS test SDK hashes match official packer'
