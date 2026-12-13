"""GPU capture. Use the resident FP32 traversal, with read-only taps after frozen reductions."""
from core import *
from watch import Watch,memory,total
import subprocess,platform,shutil,os
from time import perf_counter as now


def solve(folder):
    import bind,kernels
    start=now()
    half=folder.name=='C'
    t=Tree('120','120',half)
    board,masks,weights=shape.inputs()
    check(board==FLOP and sha(CACHE/'rank.bin')==RANK,'source')
    t.layouts(masks,CARDS)
    kernels.generate(folder/'packed.ptx')
    samples={k:resolve(t,v) for k,v in SAMPLES.items()}
    evidence=folder/'gpu'
    evidence.mkdir()
    def sample(solver,g,s,best):
        if best:return
        for key,(group,i,_,_) in samples.items():
            if group!=g:continue
            n=(t.trunk+t.group)[i]
            for a,j in enumerate([i]+([child for _,child in n.edges] if n.seat==s else [])):
                width=WIDTH[s]
                p=bind.ptr(solver.val,4*width*(j+(t.pad if g else 0)))
                buf=solver.e.pull(p,width)
                put(evidence/f'{key}-{s}-{a}.bin',buf)
    src=kernels.sub(bind.src,'run(rev,g)','run(rev,g)\n                    sample(self,g,s,best)')
    src=kernels.sub(src,'run(top[1],0)','run(top[1],0)\n                sample(self,0,s,best)')
    env=dict(sample=sample)
    exec(compile(src,'archive_capture','exec'),env)
    m=Watch(folder/'packed.ptx')
    try:
        plan=t.count(m.rows[0][0])
        write(folder/'plan.json',plan)
        check(plan['admit'],'no device headroom')
        e=env['Engine'](CACHE,False,m)
        try:
            time.sleep(.25)
            m.baseline=m.stats[-1][1]
            s=env['Solver'](e,t,e.initial)
            try:
                m.arm(e.d.bytes['owned'])
                print('resident',folder.name,e.d.bytes['owned'],m.stats[-1],flush=True)
                result=s.run(256)
                check(result['half_pct']<=.5,'GPU quality')
                print('GPU',result['bb_ev'],result['half_pct'],result['train_s'],flush=True)
                banks=[]
                before=now()
                for g,(p,size) in enumerate(zip(s.avg,bank_sizes(t,half),strict=True)):
                    banks.append(put(folder/f'{g}.bin',e.pull(p,size//4)))
                    m.check()
                result.update(export_s=now()-before,d2h_total=e.d.bytes['diagnostic_readback'])
            finally:
                m.owned=0
                s.close()
        finally:e.d.close()
    finally:
        try:m.close()
        finally:write(folder/'monitor.json',m.result())
    stats=m.result()
    check(stats['resident_samples']>0 and stats['local_floor']>=plan['explicit'] and
          stats['nonlocal_peak']<=stats['nonlocal_base'] and stats['local_peak']<10*1024*MIB,'resident')
    write(folder/'result.json',result)
    # Ship only the read-only game data. CUDA logs and comparison taps are outside the study.
    archive=folder/'study'
    archive.mkdir()
    for g in range(50):(folder/f'{g}.bin').rename(archive/f'{g}.bin')
    rank=put(archive/'rank.bin',(CACHE/'rank.bin').read_bytes())
    ranges=put(archive/'ranges.bin',b''.join(arr('Q',h).tobytes()+arr('f',w).tobytes()
                                           for h,w in zip(masks,weights)))
    pin=seal(archive,dict(format=SCHEMA,game=GAME,treeSha256=info(t),nodes=t.nodes,rank=rank,ranges=ranges,
                    training='river16' if half else 'fp32',river='f16le' if half else 'f32le',
                    prefix='f32le',layout='turn-bank-river-first/1',banks=banks,
                    inputSha256=shape.LOCK['fo10-stream-04/open10.frame'],outcome='complete'))
    write(folder/'pin.json',dict(sha256=pin,wall=now()-start))


def run(root):
    import msvcrt
    root.mkdir(parents=True,exist_ok=True)
    with (root/'gpu.lock').open('ab') as lock:
        msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        for name in ['A','C']:
            d=root/name
            if (d/'state.json').exists():
                check(json.loads((d/'state.json').read_bytes())['complete'],'failed previous attempt')
                continue
            budget=min(242,int(478-total(root)))
            check(budget>=160 and shutil.disk_usage(root).free>14*1024*MIB,'budget')
            device=subprocess.check_output(['nvidia-smi','--query-gpu=name,driver_version,memory.free,temperature.gpu,utilization.gpu','--format=csv,noheader,nounits'],text=True,timeout=8).strip()
            gpu,driver,free,temp,util=device.split(', ')
            check(gpu=='NVIDIA GeForce RTX 4070 SUPER' and int(free)>10000 and int(util)<70 and int(temp)<78
                  and min(memory()['available'],memory()['commit'])>3*1024*MIB,'busy machine')
            d.mkdir()
            state=dict(complete=False,device=device,python=platform.python_version(),budget=budget,
                       source={f.name:sha(f) for f in [HERE/'core.py',Path(__file__),HERE.parent/'resident_two/bind.py']})
            start=now()
            try:
                subprocess.run([sys.executable,'-B','-u',__file__,'worker',d],timeout=budget,check=True)
                state['complete']=True
            finally:
                state['seconds']=now()-start
                write(d/'state.json',state)
                print(name,'total',total(root),flush=True)


if __name__=='__main__':
    if sys.argv[1]=='worker':solve(Path(sys.argv[2]))
    elif sys.argv[1]=='pair':run(Path(sys.argv[2]).resolve() if len(sys.argv)>2 else ROOT)
    else:raise ValueError('pair')
