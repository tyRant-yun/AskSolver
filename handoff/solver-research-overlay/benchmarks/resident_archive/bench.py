"""Independent cold process per initial path. Hand data stay in target/."""
from reader import *
from guard import memory
import subprocess
import math


def probe(root,name,first):
    out=root/name
    begin=now()
    game=open_case(root,name)
    opened=now()
    data0=game.read_bytes
    data=game.query(SAMPLES[first])
    queried=now()
    data1=game.read_bytes
    check(data is game.query(SAMPLES[first]),'hot cache')
    hot=now()
    result=dict(case=name,path=first,load_s=opened-begin,first_s=queried-opened,hot_s=hot-queried,
                open_bytes=data0,query_bytes=data1-data0,peak_ws=memory()['worker_peak_ws'])
    if first=='F':
        write(out/'F.json',data)
    elif first=='TX':
        write(out/'TX.json',data)
        for k in ['TB','DX','DB']:write(out/(k+'.json'),game.query(SAMPLES[k]))
    else:
        write(out/'RX.json',data)
        write(out/'RB.json',game.query(SAMPLES['RB']))
    write(out/(first+'.time.json'),result)
    print(name,first,result['load_s'],result['first_s'],flush=True)


def reports(root,name):
    game=open_case(root,name)
    out=root/name
    timings=[]
    for k in ('TX','TB','RX','RB'):
        p=SAMPLES[k][:-1]
        begin=now()
        rows=game.report(p)
        timings.append(dict(case=name,path=k,boards=len(rows),seconds=now()-begin))
        write(out/(k+'.public.json'),rows)
        print(name,k,len(rows),timings[-1]['seconds'],flush=True)
    write(out/'reports.csv',timings)


def process(root,name):
    for first in ['F','TX','RX','reports']:
        subprocess.run([sys.executable,'-B',__file__,root,name,first],check=True)


if __name__=='__main__':
    root=Path(sys.argv[1]).resolve()
    name=sys.argv[2]
    if len(sys.argv)==3:process(root,name)
    elif sys.argv[3]=='reports':reports(root,name)
    else:probe(root,name,sys.argv[3])
