# Compile the actual C# helper embedded in the guest; test only pure geometry
# and native ABI layout. No user32 input API is invoked on the host.
$ErrorActionPreference='Stop'
$source=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'test-sealed-practice-guest.ps1')).Path
$tok=$null;$syntaxErrors=$null
[void][System.Management.Automation.Language.Parser]::ParseFile($source,[ref]$tok,[ref]$syntaxErrors)
if($syntaxErrors.Count){throw ($syntaxErrors|Out-String)}
$text=[IO.File]::ReadAllText($source)
$helper=[regex]::Match($text,'(?ms)Add-Type -TypeDefinition @"\r?\n(.*?)\r?\n"@')
if(!$helper.Success){throw 'Cannot locate native focus helper'}
Add-Type -TypeDefinition $helper.Groups[1].Value
function Assert([bool]$ok,[string]$message){if(!$ok){throw $message}}
function Bounds([int]$left,[int]$top,[int]$right,[int]$bottom){
 $r=New-Object AskSolverNativeWindow+Rect
 $r.Left=$left;$r.Top=$top;$r.Right=$right;$r.Bottom=$bottom
 return $r
}
$points=@([AskSolverNativeWindow]::CaptionCandidates((Bounds 0 0 1520 738)))
Assert ($points.Count -eq 3 -and $points[0].X -eq 760 -and $points[0].Y -eq 12 -and $points[2].Y -eq 24) 'valid caption candidates must remain centered and near the visible top'
$negative=@([AskSolverNativeWindow]::CaptionCandidates((Bounds -1920 -32 0 1040)))
Assert ($negative.Count -eq 3 -and $negative[0].X -eq -960 -and $negative[0].Y -eq -20) 'nonprimary screen coordinate geometry'
Assert (@([AskSolverNativeWindow]::CaptionCandidates((Bounds 0 0 599 800))).Count -eq 0) 'narrow screenshot/caption bounds must fail'
Assert (@([AskSolverNativeWindow]::CaptionCandidates((Bounds 0 0 1000 399))).Count -eq 0) 'short screenshot/caption bounds must fail'
$inputType=[AskSolverNativeWindow].GetNestedType('Input',[Reflection.BindingFlags]'NonPublic')
$mouseType=[AskSolverNativeWindow].GetNestedType('MouseInput',[Reflection.BindingFlags]'NonPublic')
$expectedInput=if([IntPtr]::Size -eq 8){40}else{28}
$expectedMouse=if([IntPtr]::Size -eq 8){32}else{24}
$sizeOf=[Runtime.InteropServices.Marshal].GetMethod('SizeOf',[Type[]]@([Type]))
Assert ($sizeOf.Invoke($null,[object[]]@($inputType)) -eq $expectedInput) 'SendInput INPUT ABI size mismatch'
Assert ($sizeOf.Invoke($null,[object[]]@($mouseType)) -eq $expectedMouse) 'SendInput MOUSEINPUT ABI size mismatch'
Write-Output "PASS: signed guest helper compiles, bounded caption positions and native pointer ABI are correct; host received no pointer input."
