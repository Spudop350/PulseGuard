"""Reproduce the bundled CC BY 4.0 subset from the authors' Zenodo file."""
import sys
import hashlib
from urllib.request import urlretrieve
from tempfile import TemporaryDirectory
from pathlib import Path
import numpy as np
import pandas as pd
from model import FEATURES, LEGACY_FEATURES, NUM, PROTOCOLS, STATES, DATA, SEED, SITES

URL = "https://zenodo.org/records/18923275/files/Network_Dataset.csv"
MD5 = "68d0a0c964a1134aca5bd1a287170315"

def prepare(path):
    with open(path,"rb") as f:
        if hashlib.file_digest(f,"md5").hexdigest()!=MD5:
            raise ValueError("File differs from Zenodo's published checksum")
    chunks = []
    for d in pd.read_csv(path, usecols=FEATURES+["attack_category","attack_type","traffic_type"], chunksize=50000):
        d["label"] = np.select([d.traffic_type.eq(0),d.attack_category.eq("dos"),
            d.attack_category.eq("probe") & d.attack_type.isin(["portscan_tcp","portscan_udp"]),
            d.attack_category.eq("bruteforce") & d.attack_type.isin(["ssh","ftp"])],
            [0,1,2,3],default=-1)
        ok = (d.label>=0) & d.proto.isin(PROTOCOLS) & d.conn_state.isin(STATES)
        ok &= np.isfinite(d[NUM]).all(axis=1) & (d[NUM]>=0).all(axis=1) & (d.dst_port<=65535)
        chunks.append(d.loc[ok,FEATURES+["label"]])
    # Keep the original split identical, even after restoring the source port.
    df = pd.concat(chunks).drop_duplicates(LEGACY_FEATURES+["label"])
    df = df.drop_duplicates(LEGACY_FEATURES,keep=False)
    print("Unique flows by class",df.label.value_counts().to_dict())
    output = []
    for i in range(4):
        part = df[df.label==i].sample(9000,random_state=SEED+i).copy()
        part["split"] = np.repeat(["train","validation","test","simulation"],[6000,900,1500,600])
        part["site"] = [SITES[i-1] if i else SITES[j%3] for j in range(9000)]
        part.loc[part.split.isin(["test","simulation"]),"site"] = "-"
        output.append(part)
    # Only expand training. Never resample the original validation, test or lab flows.
    remaining = df.drop(index=pd.concat(output).index)
    for i in range(4):
        more = remaining[remaining.label==i].sample(12000,random_state=SEED+i).copy()
        more["site"] = [SITES[i-1] if i else SITES[j%3] for j in range(len(more))]
        more["split"] = "train"
        output.append(more)
    combined = pd.concat(output)
    assert combined["src_port"].between(0,65535).all()
    combined.to_csv(DATA,index=False,lineterminator="\n",compression={"method":"gzip","mtime":0})
    print("Wrote",DATA)

if __name__=="__main__":
    with TemporaryDirectory() as folder:
        if len(sys.argv)>1:
            prepare(sys.argv[1])
        else:
            path = Path(folder)/"Network_Dataset.csv"
            urlretrieve(URL,path)
            prepare(path)
