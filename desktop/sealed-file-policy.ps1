# A developer smoke-run can populate a clean interpreter with machine-specific caches.
# Do not delete them or silently omit them from the signed package: refuse the stage.
function Assert-SealedFileSet([string[]] $Paths) {
  foreach($p in $Paths) {
    if($p -match '(?i)(?:^|[/\\])__pycache__(?:[/\\]|$)|\.py[co]$') {
      throw "SEALED_STAGE_RUNTIME_CACHE: generated Python bytecode cannot be published: $p. Rebuild a fresh stage."
    }
  }
}
