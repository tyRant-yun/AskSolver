# Test-only SDK admission; keep identity equal to the existing packer.
function Copy-ReleaseWebViewTestSdk([string]$WebViewFiles,[string]$Destination){
 $pins=@{
 'Microsoft.Web.WebView2.Core.dll'='43319ABB99F77A74CC7E05C987E8E3DC9029BFD95BB2BBB9EEF61C4976998313'
 'Microsoft.Web.WebView2.WinForms.dll'='AD7FA76950F997368C17E8CC83CBAA2E75F8F9B4E66AD793CED7DB82CB66CAEC'
 'WebView2Loader.dll'='37996D81F0F3A13E93549F74F722FCE25D70B00E93E4A470C34B75D7231BFD1D'
 }
 foreach($name in $pins.Keys){
  $source=Join-Path $WebViewFiles $name
  if((Get-FileHash -LiteralPath $source).Hash -ne $pins[$name]){throw "SDK prerequisite differs: $name"}
  Copy-Item -LiteralPath $source -Destination $Destination
 }
}
