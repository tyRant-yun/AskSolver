# Only one disposable Sandbox; no runtime installer or Product is run.
$ErrorActionPreference='Stop'
$out='C:\Results'
$evidence=@{guest=$env:USERNAME;os=[Environment]::OSVersion.VersionString;exitCode=$null;trace='';diagnostic=''}
try {
  if($env:USERNAME -ne 'WDAGUtilityAccount'){throw 'Expected isolated Sandbox account'}
  if(@(Get-ChildItem Env: | Where-Object {$_.Name -match '^WEBVIEW2_'}).Count){throw 'Unexpected WebView2 environment override; default-runtime evidence is not established'}
  $root=Join-Path $env:TEMP ('asksolver-env-'+[Guid]::NewGuid().ToString('N'))
  $null=New-Item -ItemType Directory -Path $root
  # Match the product's diagnostic key and both registry views; hints do not determine readiness.
  $evidence.runtimeRegistration=@(foreach($hive in 'LocalMachine','CurrentUser'){
    foreach($view in 'Registry32','Registry64'){
      $base=$null;$key=$null
      try{
        $base=[Microsoft.Win32.RegistryKey]::OpenBaseKey($hive,$view)
        $key=$base.OpenSubKey('SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}')
        if($key){@{hive=$hive;view=$view;pv=[string]$key.GetValue('pv')}}
      }catch [System.Security.SecurityException]{}catch [UnauthorizedAccessException]{}catch [IO.IOException]{}
      finally{if($key){$key.Dispose()};if($base){$base.Dispose()}}
    }
  })
  $edge=Join-Path ${env:ProgramFiles(x86)} 'Microsoft\EdgeWebView\Application'
  $evidence.runtimeDirectories=@(if(Test-Path $edge){Get-ChildItem $edge -Directory|Select-Object -ExpandProperty Name})
  $evidence.freeBytes=(Get-PSDrive C).Free
  Copy-Item 'C:\Input\probe.exe','C:\Input\Microsoft.Web.WebView2.Core.dll','C:\Input\Microsoft.Web.WebView2.WinForms.dll','C:\Input\WebView2Loader.dll' -Destination $root
  $trace=Join-Path $root 'trace.txt'
  $proc=Start-Process -FilePath (Join-Path $root 'probe.exe') -ArgumentList @(('"'+(Join-Path $root 'profile')+'"'),('"'+$trace+'"')) -PassThru
  if($proc.WaitForExit(45000)){$evidence.exitCode=$proc.ExitCode}else{$proc.Kill();$evidence.diagnostic='Probe timed out'}
  if(Test-Path $trace){$evidence.trace=[IO.File]::ReadAllText($trace)}
} catch {$evidence.diagnostic=$_.ToString()}
finally{
  [IO.File]::WriteAllText((Join-Path $out 'guest.pending.json'),($evidence|ConvertTo-Json -Depth 5))
  Move-Item -LiteralPath (Join-Path $out 'guest.pending.json') -Destination (Join-Path $out 'guest.json')
  if($env:USERNAME -eq 'WDAGUtilityAccount'){& shutdown.exe /s /t 3 /f | Out-Null}
}
