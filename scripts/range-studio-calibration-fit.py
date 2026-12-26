#!/usr/bin/env python3
"""Leave-one-opener-out weighted calibration; not a poker solve.
Input exported physical observations. scipy only for offline model fitting.
"""
import json,sys,math
import numpy as np
from scipy.optimize import minimize
from scipy.special import expit, logit
from collections import defaultdict
EPS=1e-4
REG=0.006
def predict(x,b,cap,goal,clip=False):
    z=x@b
    mass=cap.sum()
    assert 0<goal<mass
    lo,hi=-700.,700.
    for _ in range(64):
        t=(lo+hi)*.5
        q=expit(z+t)
        if clip: q=np.clip((q-EPS)/(1-2*EPS),0,1)
        if cap@q<goal:lo=t
        else:hi=t
    q=expit(z+hi)
    if clip:q=np.clip((q-EPS)/(1-2*EPS),0,1)
    return q,hi
def fit(rows,counts,dimensions):
    packed=[]
    for r in rows:
        x=np.array(r["features"],dtype=float)
        source=np.array(r["source"],dtype=float)
        cap=counts*source
        a=np.array(r["actual"],dtype=float)
        y=np.divide(a,source,out=np.zeros_like(a),where=source>0)
        packed.append((x,cap,y,r["target"]))
    total=sum(w.sum() for _,w,_,_ in packed)
    def loss(b):
        L=0.;grad=np.zeros(dimensions)
        for x,w,y,target in packed:
            q,t=predict(x,b,w,target)
            z=x@b+t
            L+=np.dot(w,np.logaddexp(0,z)-y*z)
            grad+=x.T@(w*(q-y))
            # dL/dt = sum(w*(q-y)) = 0 by the mass constraint.
        return L/total+REG*np.dot(b,b)/2,grad/total+REG*b
    res=minimize(loss,np.zeros(dimensions),jac=True,method="L-BFGS-B",bounds=[(-30,30)]*dimensions,options={"maxiter":250,"ftol":1e-11,"gtol":1e-7})
    if not res.success: raise RuntimeError(str(res.message))
    return res.x
def metric(r,pred,counts):
    target=np.array(r["actual"])
    delta=np.abs(pred-target);cap=np.array(r["source"])
    m=delta@counts;moved=m/2
    assert abs(pred@counts-r["target"]) < 2e-7, (r["path"],pred@counts,r["target"])
    return {"weightedL1Combos":float(m),"movedCombos":float(moved),"wmaePP":float(100*m/r["mass"]),"maxAbsoluteReachPP":float(100*delta.max())}
def profile(d,stage,objective,b):
    return {"version":"range-profile/2-research","quality":"weak-reference-fit","sourceId":"alfredzimmer/gto-lab@1a5b8bc75efbc004779bc3af0e44186a972b4d79", "sourceHash":d["sourceHash"],"context":{"table":"6max","stackBb":100,"rakeModel":"no rake modeled","anteBb":0,"openSizes":[2.5,3],"sbOpen":3,"otherOpen":2.5,"threeBetIP":3,"threeBetOOP":4,"fourBetMultiplier":2.3},"stage":stage,"objective":objective,"features":d["featureNames"],"coefficients":b.tolist()}

def pool_scores(rows,counts,alpha):
    # Alpha is a pseudo-reach observation per class, not a fabricated play.
    # Zero observed support stays explicitly attached to the profile.
    support=np.sum([r["source"] for r in rows],axis=0,dtype=float)
    used=np.sum([r["actual"] for r in rows],axis=0,dtype=float)
    prior=float(used@counts/(support@counts))
    prior=np.clip(prior,0.001,0.999)
    q=(used+alpha*prior)/(support+alpha)
    return logit(np.clip(q,0.000001,0.999999)),support
def pool_predict(r,scores,counts):
    cap=np.array(r["source"],dtype=float)
    q,_=predict(np.asarray(scores)[:,None],np.ones(1),cap*counts,r["target"],clip=True)
    return cap*q
def select_alpha(rows,counts):
    candidates=[0.03,0.25,1.0]
    groups=sorted(set(r["opener"] for r in rows))
    if len(groups)<2:return 0.25
    losses={}
    for a in candidates:
        all_errors=[]
        for g in groups:
            tr=[r for r in rows if r["opener"]!=g];te=[r for r in rows if r["opener"]==g]
            score,_=pool_scores(tr,counts,a)
            all_errors.extend(metric(r,pool_predict(r,score,counts),counts)["wmaePP"] for r in te)
        losses[a]=float(np.mean(all_errors))
    return min(candidates,key=lambda a:losses[a])
def class_profile(d,stage,objective,scores,support):
    p=profile(d,stage,objective,np.zeros(len(d["featureNames"])))
    p["classScores"]=dict(zip(d["labels"],scores.tolist()))
    p["classSupport"]=dict(zip(d["labels"],support.tolist()))
    return p
d=json.load(open(sys.argv[1]))
counts=np.array(d["comboCounts"],dtype=float);dims=len(d["featureNames"]);result={"sourceHash":d["sourceHash"],"split":"all rows with the held-out opener; no same-opener later action in training", "regularization":REG,"families":{},"samples":len(d["samples"]),"skipped":d["skipped"],"maxRawRowError":d["maxRawRowError"]}
for stage,objective in sorted(set((r["stage"],r["objective"]) for r in d["samples"])):
    rows=[r for r in d["samples"] if (r["stage"],r["objective"])==(stage,objective)]
    openers=sorted(set(r["opener"] for r in rows));esc=[];folds={}
    for opener in openers:
        train=[r for r in rows if r["opener"]!=opener];test=[r for r in rows if r["opener"]==opener]
        assert train and test and all(r["opener"]!=opener for r in train)
        b=fit(train,counts,dims);alpha=select_alpha(train,counts);scores,support=pool_scores(train,counts,alpha)
        folds[opener]={"train":len(train),"test":len(test),"profile":profile(d,stage,objective,b),"pooledClassProfile":class_profile(d,stage,objective,scores,support),"innerSelectedAlpha":alpha,"unobservedClasses":int(sum(support==0))}
        for r in test:
            cap=np.array(r["source"]);q,_=predict(np.array(r["features"]),b,cap*counts,r["target"],clip=True)
            pred=cap*q
            pool=pool_predict(r,scores,counts)
            methods={"weakReferenceFit":metric(r,pred,counts),"pooledClassFit":metric(r,pool,counts)}
            for kind in ["old","next"]:
                for shape,data in r[kind].items():methods[kind+"-"+shape]=metric(r,np.array(data),counts)
            esc.append({"path":r["path"],"actor":r["actor"],"opener":opener,"target":r["target"],"mass":r["mass"],"methods":methods,"fitPrediction":pred.tolist(),"poolPrediction":pool.tolist()})
    aggregate={}
    for method in esc[0]["methods"]:
        values=[r["methods"][method] for r in esc]
        aggregate[method]={"meanWmaePP":float(np.mean([m["wmaePP"] for m in values])),"pooledWmaePP":float(100*sum(m["weightedL1Combos"] for m in values)/sum(r["mass"] for r in esc)),"meanMovedCombos":float(np.mean([m["movedCombos"] for m in values])),"worstWmaePP":float(max(m["wmaePP"] for m in values))}
    key=stage+":"+objective
    alpha=select_alpha(rows,counts);scores,support=pool_scores(rows,counts,alpha)
    result["families"][key]={"samples":len(rows),"folds":folds,"aggregate":aggregate,"heldOut":esc,"allDataProfile":profile(d,stage,objective,fit(rows,counts,dims)),"allDataPooledProfile":class_profile(d,stage,objective,scores,support),"allDataAlpha":alpha}
    print(key,len(rows),{k:round(v["meanWmaePP"],3) for k,v in aggregate.items()},flush=True)
json.dump(result,open(sys.argv[2],"w"),indent=2)
