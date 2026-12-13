"""A1 fixture, typed public paths and integrity-checked bank layout."""
from pathlib import Path
import sys, json, hashlib, array, struct, time
HERE=Path(__file__).resolve().parent
sys.path.insert(1,str(HERE.parent/'resident_two'))
from rules import Tree,WIDTH,check,sha,shape,BASE,MIB
from shape import DECK
from guard import write
ROOT=HERE.parents[1]/'target/archive-a1'
CACHE=HERE.parents[1]/'target/compact-v1/rb'
FLOP=[26,21,0]
TURN,RIVER=42,38
CARDS=[i for i in range(52) if i not in FLOP]
RANK='2218dcd015a06a8f7389fa8ffe7fb512995c6fb69c3c6b7489a7f56f4321c277'
SCHEMA='riverline-hu-packed-study/1'
GAME=dict(board=['8h','7d','2c'],potCbb=2000,stackCbb=9000,minBetCbb=100,rake='none',
          opens=[[33,75],[50,75],[33,120]],raisePct=60,raises=1,jamMatchedSpr='3/2',
          rules='resident-two-centibb/1',hands=list(WIDTH),iterations=256)
SAMPLES={'F':[], 'TX':[0,0,'Qh'],'TB':[1,1,'Qh']}
for key in ('X','B'):
    SAMPLES['R'+key]=SAMPLES['T'+key]+[0,0,'Jh']
    SAMPLES['D'+key]=SAMPLES['R'+key]+[1]


def digest(data):return hashlib.sha256(data).hexdigest()


def arr(k,x):return array.array(k,x)


def info(t):
    fields=[(n.kind,n.seat,n.card,n.amount,n.edges,n.offset) for n in t.trunk+t.group]
    return digest(json.dumps(fields,separators=(',',':')).encode())


def resolve(t,path):
    nodes=t.trunk+t.group
    g=i=0
    board=list(FLOP)
    invested=[0,0]
    for step in path:
        n=nodes[i]
        if type(step) is int:
            check(n.kind=='d' and 0<=step<len(n.edges),'action index')
            a,i=n.edges[step]
            if a>0:invested[n.seat]=(n.amount-2000)//2+a
            elif a==-1:invested[n.seat]=invested[1-n.seat]
        else:
            check(n.kind=='c' and step in DECK and DECK.index(step) not in board,'deal')
            c=DECK.index(step)
            if not g:g=CARDS.index(c)+1;i=n.edges[0][1]
            else:i=n.edges[[x for x in CARDS if x!=board[3]].index(c)][1]
            board.append(c)
    return g,i,board,invested


def bank_sizes(t,half):
    return [4*t.units[0]]+[4*size-(2*cut if half else 0) for size,cut,_,_ in t.infos]


def put(path,buf):
    with path.open('xb') as f:f.write(buf)
    return [len(memoryview(buf).cast('B')),digest(buf)]


def seal(folder,manifest):
    tmp=folder/'pending.json'
    write(tmp,manifest)
    tmp.rename(folder/'manifest.json')
    return sha(folder/'manifest.json')
