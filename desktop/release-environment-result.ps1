# Exit+ordered observation are both required. No installation or product PASS is inferred.
function Get-ReleaseEnvironmentResult([Nullable[int]]$ExitCode,[object]$Trace) {
  if($Trace -isnot [string]){return 'UNKNOWN_ENVIRONMENT'}
  $lines=@($Trace -split "\r?\n")
  $detected=@($lines|Where-Object {$_ -cmatch '^DETECTED \d+\.\d+\.\d+\.\d+'})
  $created=@($lines|Where-Object {$_ -cmatch '^CREATED \d+\.\d+\.\d+\.\d+'})
  $navigated=@($lines|Where-Object {$_ -ceq 'NAVIGATED'})
  $allErrors=@($lines|Where-Object {$_ -cmatch '^ERROR '})
  $errors=@($lines|Where-Object {$_ -cmatch '^ERROR (default-detection|default-create|default-control|offline-navigation) '})
  if($ExitCode -eq 0 -and $detected.Count -eq 1 -and $created.Count -eq 1 -and $navigated.Count -eq 1 -and
     $allErrors.Count -eq 0 -and [Array]::IndexOf($lines,$detected[0]) -lt [Array]::IndexOf($lines,$created[0]) -and
     [Array]::IndexOf($lines,$created[0]) -lt [Array]::IndexOf($lines,$navigated[0])){
    return 'READY_EXISTING_RUNTIME'
  }
  # Loader/type failure or ambiguous HRESULT alone is not proof of environmental runtime absence.
  if($errors -match '^ERROR (default-detection|default-create|default-control) HRESULT=0x[0-9A-Fa-f]{8} System\.(DllNotFoundException|BadImageFormatException|EntryPointNotFoundException|TypeLoadException|MissingMethodException|TypeInitializationException|IO\.(FileLoadException|FileNotFoundException)):'){return 'UNKNOWN_ENVIRONMENT'}
  if($ExitCode -eq 2 -and $allErrors.Count -eq 1 -and $errors.Count -eq 1 -and !$navigated.Count){return 'BLOCKED_ENVIRONMENT'}
  return 'UNKNOWN_ENVIRONMENT'
}
