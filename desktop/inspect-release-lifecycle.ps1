# Read immutable launchers as .NET assemblies only; never invoke their entry point.
param([Parameter(Mandatory)][string]$Zip,[Parameter(Mandatory)][string]$StandardExe,[Parameter(Mandatory)][string]$OldExe,[Parameter(Mandatory)][string]$OldOfflineExe)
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
$z=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Zip).Path);$files=@{}
try{
 foreach($e in $z.Entries){if(!$e.Name){continue};$n=$e.FullName.Replace('\','/');if($files.ContainsKey($n)){throw "Duplicate ZIP path $n"}
 $s=$e.Open();try{$files[$n]=Sha $s}finally{$s.Dispose()}}
 $s=$z.GetEntry('dist/build.json').Open();$r=[IO.StreamReader]::new($s);try{$build=$r.ReadToEnd()|ConvertFrom-Json}finally{$r.Dispose()}
}finally{$z.Dispose()}
@{files=$files;build=$build;standard=Exe $StandardExe;oldStandard=Exe $OldExe;oldOffline=Exe $OldOfflineExe}|ConvertTo-Json -Depth 12 -Compress
