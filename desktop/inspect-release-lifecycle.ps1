# Read immutable launchers as .NET assemblies only; never invoke their entry point.
param([Parameter(Mandatory)][string]$Zip,[Parameter(Mandatory)][string]$StandardExe,[Parameter(Mandatory)][string]$OldExe,[Parameter(Mandatory)][string]$OldOfflineExe,[string]$OldZip)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Sha($stream){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
function Exe($path){
 $f=(Resolve-Path -LiteralPath $path).Path; $a=[Reflection.Assembly]::LoadFile($f)
 $s=$a.GetManifestResourceStream('Riverline.CpuPayload.zip');if(!$s){throw 'Missing embedded ZIP'}
 try{$zipSha=Sha $s}finally{$s.Dispose()}
 $binding=[Reflection.BindingFlags]'Static,Public,NonPublic'; $t=$a.GetType('ReleasePin',$true)
 @{sha256=(Get-FileHash -LiteralPath $f).Hash.ToLowerInvariant();embeddedSha256=$zipSha;serial=$t.GetField('Serial',$binding).GetRawConstantValue();key=$t.GetField('Key',$binding).GetRawConstantValue()}
}
function InspectZip($path){
$z=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $path).Path);$files=@{};$text=@{}
try{
 foreach($e in $z.Entries){if(!$e.Name){continue};$n=$e.FullName.Replace('\','/');if($files.ContainsKey($n)){throw "Duplicate ZIP path $n"}
 $s=$e.Open();try{$files[$n]=Sha $s}finally{$s.Dispose()}}
 foreach($n in 'dist/build.json','dist/index.html','CORRESPONDING-SOURCE.md'){
  $e=$z.GetEntry($n);if($e -and $e.Length -le 1048576){
   $s=$e.Open();$r=[IO.StreamReader]::new($s);try{$text[$n]=$r.ReadToEnd()}finally{$r.Dispose()}
  }
 }
 $build=$text['dist/build.json']|ConvertFrom-Json
}finally{$z.Dispose()}
return @{files=$files;build=$build;text=$text}
}
$target=InspectZip $Zip
$old=if($OldZip){InspectZip $OldZip}else{$null}
@{files=$target.files;build=$target.build;text=$target.text;old=$old;standard=Exe $StandardExe;oldStandard=Exe $OldExe;oldOffline=Exe $OldOfflineExe}|ConvertTo-Json -Depth 12 -Compress
