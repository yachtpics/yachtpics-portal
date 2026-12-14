"""Simultaneously sounding sampled voices over time, per instrument, from a note log + a pack folder."""
import json, sys, os, subprocess, numpy as np
SR=44100; FR=0.01
DEF_REL={"piano":0.45,"epiano":0.4,"strings":0.9,"pad":1.4,"nylon":0.35,"bass":0.1}
_cache={}
def dec(data):
    r=subprocess.run(["ffmpeg","-v","error","-f","mp3","-i","pipe:0","-f","f32le","-ac","1","-ar",str(SR),"pipe:1"],input=data,capture_output=True,check=True)
    return np.frombuffer(r.stdout,dtype=np.float32)
def pack(folder):
    if folder in _cache: return _cache[folder]
    ix=json.load(open(f"{folder}/index.json")); out={}
    for k,e in ix["instruments"].items():
        if k=="drums": continue
        blob=open(f"{folder}/{e['file']}","rb").read(); notes=[]
        for n in e["notes"]:
            x=dec(blob[n["offset"]:n["offset"]+n["length"]])
            i0=next((i for i in range(min(len(x),2646)) if abs(x[i])>0.002),0)
            x=x[i0:]; h=int(FR*SR); fr=np.sqrt(np.array([np.mean(x[i:i+h]**2) for i in range(0,len(x)-h,h)])+1e-12)
            notes.append((n["midi"],n.get("vel"),fr))
        out[k]=(e,notes)
    _cache[folder]=out; return out
def pick(notes,midi,vel):
    mids=[n[0] for n in notes]; lo,hi=mids[0],mids[-1]; m=midi
    while m>hi+5 and m-12>=lo-5: m-=12
    while m<lo-5 and m+12<=hi+5: m+=12
    best=min(range(len(notes)),key=lambda i:(abs(notes[i][0]-m),i))
    base=notes[best][0]
    if notes[best][1] is None: return notes[best],m
    cands=[n for n in notes if n[0]==base]
    fit=[n for n in cands if vel<=n[1]]
    return (min(fit,key=lambda n:n[1]) if fit else max(cands,key=lambda n:n[1])),m
def sounding(notesjson,folder,dur=30.0):
    P=pack(folder); T=int(dur/FR); cnt={}
    for ev in json.load(open(notesjson)):
        inst=ev["i"]
        if inst not in P: continue
        e,notes=P[inst]; (sm,_,fr),m=pick(notes,ev["m"],ev["v"]); rate=2**((m-sm)/12)
        at=max(0,ev["at"]); off=at+max(0.004,ev["d"]); rel=ev.get("r") or DEF_REL[inst]
        t=np.arange(int(at/FR),min(T,int((off+rel)/FR)+1))*FR
        if len(t)==0: continue
        idx=((t-at)*rate/FR).astype(int)
        if inst in ("strings","pad"):
            lp=int(1.5/FR); idx=np.where(idx>=len(fr)-int(1.0/FR), lp+(idx-lp)%(len(fr)-int(1.0/FR)-lp), idx)
        s=np.where(idx<len(fr),fr[np.clip(idx,0,len(fr)-1)],0)
        g=np.where(t<=off,1.0,10**(-3*(t-off)/rel))
        env=s*g; on=env>env.max()*0.01
        c=cnt.setdefault(inst,np.zeros(T)); c[(t[on]/FR).astype(int)]+=1
    return cnt
if __name__=="__main__":
    nj,f1,f2=sys.argv[1:4]
    for tag,f in (("current",f1),("v2",f2)):
        c=sounding(nj,f); tot=sum(c.values())
        print(tag, "total med/p90/max %.0f/%.0f/%.0f"%(np.median(tot),np.percentile(tot,90),tot.max()), {k:"%.0f/%.0f/%.0f"%(np.median(v),np.percentile(v,90),v.max()) for k,v in c.items()})
