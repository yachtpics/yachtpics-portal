import sys, glob, os, re
sys.path.insert(0, "/home/claude/music-tools")
import numpy as np
from mtlib import *
S="/home/claude/music-src/"
def probe(files, namefn, seg=(0.3,1.5), fmin=25):
    for f in files:
        m,_=load(f); o=onset(m)/SR
        x=m[int((o+seg[0])*SR):int((o+seg[1])*SR)]
        f0=yin_f0(x,fmin=fmin)
        nm=namefn(os.path.basename(f))
        print(f"{os.path.basename(f):40s} name={nm} det={midi_of(f0):6.2f}")
which=sys.argv[1]
if which=="vln": probe(sorted(glob.glob(S+"VSCO-2-CE/Strings/Violin Section/susVib/*_v1.wav")), lambda b: re.search(r"_([A-G]#?\d)_",b).group(1))
if which=="vla": probe(sorted(glob.glob(S+"VSCO-2-CE/Strings/Viola Section/susvib/*_v1_1.wav")), lambda b: re.search(r"_([A-G]#?\d)_",b).group(1))
if which=="vc": probe(sorted(glob.glob(S+"VSCO-2-CE/Strings/Cello Section/susvib/*_v1_1.wav")), lambda b: re.search(r"_([A-G]#?\d)_",b).group(1))
if which=="gtr": probe(sorted(glob.glob(S+"spanish-classical-guitar/samples/*.flac")), lambda b: b[:-5], seg=(0.1,0.8))
if which=="bass": probe(sorted(glob.glob(S+"karoryfer.meatbass/Samples/pizz/[ace]*_vl3_rr1.wav")+glob.glob(S+"karoryfer.meatbass/Samples/pizz/gb*_vl3_rr1.wav")), lambda b: b.split("_")[0], seg=(0.1,0.8), fmin=20)
if which=="pno": probe(sorted(glob.glob(S+"VCSL/Chordophones/Zithers/Grand Piano, Steinway B/NoSus/*_vl3_*.wav")), lambda b: b.split("_")[3], seg=(0.15,1.0))
