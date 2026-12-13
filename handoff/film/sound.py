"""Prepare new sentence masters or rebuild the comparison mix from shipped WAVs."""
import json,sys,subprocess,pathlib
import numpy as np
import soundfile as sf
P=pathlib.Path
ff=next(P('node_modules/@remotion').glob('compositor-win*/ffmpeg.exe'))
S=48000
def master(x,src,target,rate=1):
    args=[str(ff),'-loglevel','error','-y','-i',str(src),'-af',f'atempo={rate},loudnorm=I={x}:LRA=8:TP=-2','-ar',str(S),'-ac','1',str(target)]
    subprocess.run(args,check=True)
stems=P('public/vo')
stems.mkdir(exist_ok=True)
def cut(voice,key,start,end,rate=1,skip=None):
    x,s=sf.read('.work/'+voice+'-'+key+'.wav')
    if skip: x=np.concatenate([x[:int(skip[0]*s)],x[int(skip[1]*s):]]);end-=skip[1]-skip[0]
    x=x[round(s*start):round(s*end)]
    x[:240]*=np.linspace(0,1,240)
    x[-720:]*=np.linspace(1,0,720)
    sf.write('.work/trim.wav',x,s)
    master(-17,'.work/trim.wav',stems/(voice+'-'+key+'.wav'),rate)
if '--new' in sys.argv:
    cut('Serena','flop',.162,2.92)
    cut('Serena','queen',.17,2.56)
    cut('Serena','aa',.14,4.70)
    cut('Uncle_Fu','flop',.59,4.03,1.01,(2.32,2.61))
    cut('Uncle_Fu','queen',.73,3.29)
    cut('Uncle_Fu','aa',.86,6.8,1.115)
    for voice in ['Serena','Uncle_Fu']:
        cut(voice,'terms',.12 if voice=='Serena' else .65,6)
def effect(t,f,amp,tau):
    a=np.arange(int(S*.85))/S
    y=amp*np.exp(-a/tau)*(1-np.exp(-a*1500))*np.sin(2*np.pi*f*a)
    b=round(S*t);fx[b:b+len(y)]+=y
fx=np.zeros(S*348//30)
for frame,freq in [(49,540),(87,675),(163,810)]:
    effect(frame/30,freq,.057,.032)
    effect(frame/30,freq*2.2,.033,.010)
    effect(frame/30,156,.061,.026)
for t,f in [(7.69,405),(7.78,607.5),(7.86,810)]:
    effect(t,f,.019,.155)
sf.write('public/vo/accents.wav',fx,S)
for voice in ['Serena','Uncle_Fu']:
    vo=np.zeros_like(fx)
    for key,frm in [('flop',9),('queen',101),('aa',177)]:
        x,s=sf.read(stems/(voice+'-'+key+'.wav'));assert s==S
        b=round(S*frm/30)
        print(voice,key,b/S, (b+len(x))/S)
        vo[b:b+len(x)]+=x
    sf.write('out/'+voice+'.wav',vo,S)
    assert max(abs(vo+fx))<1
    sf.write('.work/'+voice+'-mix.wav',vo+fx,S)
