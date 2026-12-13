import os,sys,time,pathlib,json
os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',HF_HOME=str(pathlib.Path('.work/hf').resolve()))
import torch,numpy as np,soundfile as sf
from qwen_tts import Qwen3TTSModel
torch.set_num_threads(6)
gpu=torch.cuda.is_available()
model=Qwen3TTSModel.from_pretrained(str(pathlib.Path('.work/Qwen').resolve()),device_map='cuda:0' if gpu else 'cpu',dtype=torch.bfloat16 if gpu else torch.float32,attn_implementation='sdpa')
print(model.get_supported_speakers(),flush=True)
for key,line in json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8-sig')).items():
    for voice in (sys.argv[2:] or ['Serena','Uncle_Fu']):
        torch.manual_seed(216)
        start=time.time()
        wavs,sr=model.generate_custom_voice(text=line,language='Chinese',speaker=voice,max_new_tokens=120,temperature=0.65,top_k=30)
        x=wavs[0]
        sf.write(f'.work/{voice}-{key}.wav',x,sr,subtype='PCM_16')
        print(key,voice,len(x)/sr, time.time()-start,flush=True)
