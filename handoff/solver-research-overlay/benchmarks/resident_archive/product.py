"""Read-only test of the existing product's schema-8 block contract, not a bundle publication."""
from reader import *
import subprocess


def project(root,name,product):
    g=open_case(root,name)
    nodes=[]
    tree=[]
    order=[sorted(range(h),key=lambda i:[DECK.index(g.names[s][i][j:j+2]) for j in [0,2]])
           for s,h in enumerate(WIDTH)]
    ranges=[[dict(combo=g.names[s][j],weight=g.weights[s*671+j]) for j in seq] for s,seq in enumerate(order)]
    for k,path in SAMPLES.items():
        x=json.loads((root/name/(k+'.json')).read_bytes())
        for s,seat in enumerate(x['seats']):seat['rows']=[seat['rows'][j] for j in order[s]]
        nodes.append(dict(**x,key=k))
        group,i,*_=resolve(g.t,path)
        n=g.nodes[i]
        acts=[]
        for a,j in n.edges:
            act=dict(child=j+max(0,group-1)*len(g.t.group))
            if a<=0:act.update(kind={0:'check',-1:'call',-2:'fold'}[a])
            else:act.update(kind='bet-to' if n.edges[0][0]==0 else 'raise-to',toCbb=a)
            acts.append(act)
        tree.append(dict(node=x['id'],path=x['path'],kind='decision',actor=x['actor'],actions=acts))
    game={k:GAME[k] for k in ('board','potCbb','stackCbb','minBetCbb','rake')}
    game.update(format='riverline-hu-game/1',ranges=ranges)
    payload=dict(nodes=nodes,tree=tree,game=game,origin=dict(kind='external-import',sourceFormat=SCHEMA,sourceSha256=g.pin))
    source=root/name/'projection.private.json'
    source.write_text(json.dumps(payload,allow_nan=False),encoding='utf8')
    result=subprocess.check_output(['node','--experimental-strip-types',HERE/'product.mjs',product,source],text=True)
    return [dict(case=name,**v) for v in json.loads(result)]


if __name__=='__main__':
    root=Path(sys.argv[1])
    product=Path.home()/'Riverline-Source-Integration-20261212/product-conditional-gpu-details'
    rows=[r for name in sys.argv[2] for r in project(root,name,product)]
    write(root/('product-'+sys.argv[2]+'.csv'),rows)
    print('accepted, rejected',sum(r['passed'] for r in rows),sum(r['refused'] for r in rows))
