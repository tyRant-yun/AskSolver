"""One final cast, and a complete action-slot scan without per-hand export."""
from reader import *
import shutil


def convert(root):
    start=now()
    a=open_case(root,'A')
    lib=a.lib
    target=root/'B/study'
    target.mkdir(parents=True)
    for file in ['ranges.bin','rank.bin','0.bin']:shutil.copyfile(a.folder/file,target/file)
    m=a.m.copy()
    m.update(river='f16le',parent=a.pin,banks=[m['banks'][0]])
    full=Tree('120','120',True)
    full.layouts(a.sides,CARDS)
    for g,(_,cut,_,_) in enumerate(full.infos,1):
        raw,n,*_=a.bank(g)
        out=arr('H',[0])*cut
        check(lib.convert(cut,ptr(raw),ptr(out))==0,'overflow')
        out.frombytes(memoryview(raw)[cut:])
        m['banks'].append(put(target/f'{g}.bin',out))
        del raw,out
    pin=seal(target,m)
    write(root/'B/pin.json',dict(sha256=pin,wall=now()-start))
    print('converted B',now()-start,flush=True)


def scan(root,out):
    start=now()
    a,b,c=[open_case(root,x) for x in 'ABC']
    check(b.m['parent']==a.pin and a.m['ranges']==b.m['ranges']==c.m['ranges'],'pair identity')
    t=a.t
    t.layouts(a.sides,CARDS)
    hist=arr('Q',[0])*(6*30001)
    peak=arr('f',[0])*6
    sums=arr('Q',[0])*36
    prefix=True
    for g,(_,cut,idx,_) in enumerate(t.infos,1):
        rows=arr('i',[])
        for side,j,o,k,_ in t.dec:
            if o:rows.extend([idx[side][2*j],idx[side][2*j+1]&65535,k])
        x,y,z=[game.bank(g)[0] for game in (a,b,c)]
        check(memoryview(x)[cut:]==memoryview(y)[cut//2:],'B prefix changed')
        prefix &= memoryview(x)[cut:]==memoryview(z)[cut//2:]
        check(a.lib.scan(len(rows)//3,*map(ptr,[rows,x,y,z,hist,peak,sums]))==0,'scan invalid')
        del x,y,z
    table=[]
    for i in range(6):
        n,medium,big,lost,count,flip=sums[i*6:i*6+6]
        if not i%2:check(n==t.river_cells,'river coverage')
        acc=0
        for j,num in enumerate(hist[30001*i:30001*i+30001]):
            acc+=num
            if 100*acc>=99*n:break
        table.append(dict(pair=['AB','AC','BC'][i//2],subset=['all','rareA'][i%2],n=n,
               p99_upper_pp=min(peak[i]*100,(j+1)/10000) if j<30000 else peak[i]*100,
               max_pp=peak[i]*100,over_0_1pp=medium,over_1pp=big,lost=lost,
               rows=count if count else None,mode_flips=flip if count else None))
    write(out/'slots.csv',table)
    write(out/'scan.json',dict(seconds=now()-start,flop_identical=a.top==b.top==c.top,
                               turn_identical=prefix,river_slots=t.river_cells))
    print('slot scan',now()-start,flush=True)


if __name__=='__main__':
    root=Path(sys.argv[2])
    if sys.argv[1]=='convert':convert(root)
    elif sys.argv[1]=='scan':scan(root,Path(sys.argv[3]))
