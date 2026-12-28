"""Simulated clients share model parameters and aggregate statistics, never flow rows."""
import os
os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"
from pathlib import Path
from copy import deepcopy
import time
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.neural_network import MLPClassifier
from sklearn.metrics import accuracy_score, precision_recall_fscore_support, confusion_matrix

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "flows.csv.gz"
LABELS = ["Normal", "DoS", "Port scanning", "Brute force", "DDoS", "OS fingerprinting", "HTTP flood"]
SITES = "ABC"
NUM = ["duration", "src_bytes", "dst_bytes", "src_pkts", "dst_pkts", "src_ip_bytes", "dst_ip_bytes", "dst_port"]
LEGACY_FEATURES = NUM + ["proto", "conn_state"]
FEATURES = LEGACY_FEATURES + ["src_port"]
PROTOCOLS = ["tcp","udp","icmp"]
STATES = "S0 S1 SF REJ S2 S3 RSTO RSTR RSTOS0 RSTRH SH SHR OTH".split()
PORTS = [21,22,53,80,123,443,8080]
SEED = 37
LOCAL_EPOCHS = 60
ROUNDS = 30
# Chosen on validation flows. Increase the cost of missing a brute-force flow.
NETWORK_WEIGHT = .15
BRUTE_ODDS_FACTOR = 2.25
PORT_BINS = 64

def encode(df):
    """Fixed log scales and indicators keep identical coordinates at every client."""
    numbers = df[NUM].to_numpy(dtype=float, copy=True)
    numbers[:,0] *= 1e6  # duration in microseconds
    logged = np.log1p(numbers) / [8,7,7,3,3,7,7,6]
    # Packet sizes and response asymmetry describe flow shape without using addresses.
    parts = [logged, (numbers[:,1:5]==0).astype(float),
             np.log1p(numbers[:,5:7]/np.maximum(1,numbers[:,3:5]))/4,
             np.log1p(numbers[:,3:5]/np.maximum(1,numbers[:,0:1])*1e6)/8]
    for feature, values in [('proto',PROTOCOLS), ('conn_state',STATES), ('dst_port',PORTS)]:
        parts.append(df[feature].to_numpy()[:,None] == np.array(values))
    # Count indicators and payload shape distinguish short connections.
    packets=numbers[:,3:5]
    payload=numbers[:,1:3]
    ports=numbers[:,7]
    parts.extend([packets==1, packets==2, np.log1p(payload/np.maximum(1,packets))/5,
                  np.tanh((logged[:,1]-logged[:,2])*4),
                  np.tanh((logged[:,3]-logged[:,4])*4),
                  packets[:,0]==packets[:,1], ports<1024, ports>=10000,
                  payload==0, numbers[:,0]<1000])
    source = df["src_port"].to_numpy(dtype=float)
    parts.extend([source/65535, 3*(source[:,None]//1024 == np.arange(PORT_BINS))])
    return np.column_stack(parts)

def split_xy(frame):
    return encode(frame), frame.label.to_numpy(dtype=int)

def initial(n):
    # Same architecture and seed, no training data or fitted weights yet.
    return MLPClassifier(hidden_layer_sizes=(80,), activation="tanh", solver="sgd",
                         momentum=0, batch_size=min(256,n), learning_rate_init=0.01,
                         random_state=SEED, shuffle=True)


def parameters(m):
    return [*m.coefs_, *m.intercepts_]


class Hospital:
    def __init__(self, site, frame, validation):
        self.site = site
        self.x, self.y = split_xy(frame)
        self.vx, self.vy = split_xy(validation)
        self.n = len(self.y)
        self.attacks = tuple(int(i) for i in np.unique(self.y) if i)
        self.specialty = " + ".join(LABELS[i] for i in self.attacks)
        self.baseline = initial(self.n)
        self.deployed = None

    def train_epoch(self, epoch, model=None):
        # Identical output coordinates make weights compatible across sites.
        seed = SEED + SITES.index(self.site) + 3*epoch
        order = np.random.default_rng(seed).permutation(self.n)
        network = self.baseline if model is None else model
        network.partial_fit(self.x[order], self.y[order], classes=np.arange(len(LABELS)))

    def with_weights(self, weights):
        model = deepcopy(self.baseline)
        if weights is not None:
            for dst, src in zip(parameters(model), weights, strict=True):
                if dst.shape != src.shape or not np.isfinite(src).all():
                    raise ValueError("Invalid shared weights.")
                dst[:] = src
        return model

    def validate(self, model):
        return float(model.score(self.vx, self.vy))

    def train_specialist(self):
        """Fit on this site's training split only. Trees are never averaged."""
        forest = HistGradientBoostingClassifier(max_iter=350, random_state=SEED,
                                                 early_stopping=False)
        # The boosted trees can split the continuous port value directly.
        forest.fit(self.x[:, :-PORT_BINS], self.y)
        normal = np.count_nonzero(self.y == 0)
        return self.attacks, forest, np.log(np.bincount(self.y)[list(self.attacks)] / normal)

    def prepare_validation(self, specialists):
        # Only network weights change during the rounds. Keep fixed scores local.
        self.validation_evidence = tree_evidence(specialists, self.vx)

    def validate_shared(self, weights):
        network = self.with_weights(weights)
        scores = combine(network.predict_proba(self.vx), self.validation_evidence)
        return float(np.mean(scores.argmax(axis=1) == self.vy))

    def update(self, weights, seed):
        local = self.with_weights(weights)
        order = np.random.default_rng(seed).permutation(self.n)
        local.partial_fit(self.x[order], self.y[order])
        return self.n, parameters(local), self.validate(local)


def fedavg(updates):
    sizes = [u[0] for u in updates]
    layers = zip(*(u[1] for u in updates), strict=True)
    return [np.average(layer, axis=0, weights=sizes) for layer in layers]


def tree_evidence(specialists, x):
    """Put local attack-vs-normal log odds on a common scale."""
    scores = np.zeros((len(x), len(LABELS)))
    for attacks, forest, log_prior in specialists:
        p = np.clip(forest.predict_proba(x[:, :-PORT_BINS]), 1e-6, 1)
        scores[:, list(attacks)] = np.log(p[:, 1:]) - np.log(p[:, :1]) - log_prior
        if 3 in attacks:
            scores[:, 3] += np.log(BRUTE_ODDS_FACTOR)
    return scores


def combine(probabilities, evidence):
    """Logarithmic pooling followed by a numerically stable softmax."""
    scores = NETWORK_WEIGHT * np.log(np.maximum(probabilities, 1e-15))
    scores += (1 - NETWORK_WEIGHT) * evidence
    values = np.exp(scores - scores.max(axis=1, keepdims=True))
    return values / values.sum(axis=1, keepdims=True)


class SharedDetector:
    def __init__(self, network, specialists):
        self.network = network
        self.specialists = specialists

    def predict_proba(self, x):
        return combine(self.network.predict_proba(x), tree_evidence(self.specialists, x))

    def predict(self, x):
        return self.predict_proba(x).argmax(axis=1)


def classify(model, x, attack=None):
    probabilities = model.predict_proba(x)
    # Local prediction is restricted to the three labels seen at this site.
    labels = np.arange(len(LABELS)) if attack is None else np.array([0,*attack])
    pred = labels[probabilities[:,labels].argmax(axis=1)]
    return pred, probabilities[np.arange(len(pred)),pred]


def evaluate(model, xy, version, attack=None):
    x,y = xy
    pred,_ = classify(model,x,attack)
    p,r,f,_ = precision_recall_fscore_support(y,pred,average="macro",zero_division=0)
    return dict(accuracy=float(accuracy_score(y,pred)),precision=float(p),recall=float(r),
                f1=float(f), matrix=confusion_matrix(y,pred,labels=range(len(LABELS))).tolist(),
                count=len(y),version=version)

class Federation:
    def __init__(self, catalog, checkpoint=None):
        df = catalog.data
        self.clients = []
        for site in SITES:
            frame = catalog.frames[site]
            attacks = set(frame.label) - {0}
            validation = df[(df.split=="validation") & (df.label.isin(attacks) | ((df.label==0) & (df.site==site)))]
            self.clients.append(Hospital(site,frame,validation))
        self.test = split_xy(df[df.split=="test"])
        self.pool = [df.loc[(df.split=="simulation") & (df.label==i),FEATURES].to_dict("records") for i in range(len(LABELS))]
        self.examples = [self.pool[0], [r for r in self.pool[1] if r["src_pkts"]>=10 and r["dst_pkts"]==0],
                         self.pool[2], [r for r in self.pool[3] if r["dst_port"] in (21,22)], *self.pool[4:]]
        # Guided buttons always replay a representative held-out example,
        # chosen without consulting the model or its predictions.
        self.guided = []
        for rows in self.examples:
            x = encode(pd.DataFrame(rows))
            nearest = np.argmin(np.sum((x-np.median(x,axis=0))**2,axis=1))
            self.guided.append(rows[int(nearest)])
        self.path = checkpoint or ROOT/"data"/"trained-global.npz"
        self.digest = catalog.digest()
        self.saved = False
        self.local_scores = {}
        self.specialists = None
        self.restore_local()

    def fit_local(self, report=None):
        for epoch in range(LOCAL_EPOCHS):
            for c in self.clients:
                c.train_epoch(epoch)
            if report:
                report(epoch+1, [float(np.mean(classify(c.baseline,c.vx,c.attacks)[0]==c.vy))
                                  for c in self.clients])
                time.sleep(.08)
        self.local_scores = {c.site:evaluate(c.baseline,self.test,0,c.attacks) for c in self.clients}
        if self.path.is_file():
            try:
                with np.load(self.path,allow_pickle=False) as saved:
                    self.saved = str(saved["digest"])==self.digest
            except (ValueError,KeyError,OSError):
                self.saved = False

    def restore_local(self):
        self.version = 0
        self.shared = None
        self.global_score = None
        for c in self.clients:
            c.deployed = None

    def metrics(self):
        return dict(version=self.version, local=self.local_scores,
                    shared=self.global_score, saved=self.saved and self.path.is_file(),
                    specialties={c.site:c.specialty for c in self.clients})

    def prepare_specialists(self):
        # Rebuild deterministically from matching training data on checkpoint load.
        # One read-only set of trees is shared inside this single-process demo.
        if self.specialists is None:
            self.specialists = tuple(c.train_specialist() for c in self.clients)

    def deploy(self, weights, version, save=True):
        # Prepare and evaluate all copies before switching any live predictions.
        self.prepare_specialists()
        models = [SharedDetector(c.with_weights(weights), self.specialists) for c in self.clients]
        result = evaluate(models[0], self.test, version)
        result["fedavg"] = evaluate(models[0].network, self.test, version)
        if save:
            tmp = self.path.with_suffix(".tmp.npz")
            np.savez(tmp,*weights,version=version,digest=self.digest)
            tmp.replace(self.path)
            self.saved=True
        self.shared, self.version, self.global_score = weights, version, result
        for c, model in zip(self.clients, models):
            c.deployed = model

    def resume(self):
        # Loading a previous run is always an explicit action.
        with np.load(self.path, allow_pickle=False) as saved:
            if str(saved["digest"]) != self.digest:
                raise ValueError("The saved model uses a different dataset.")
            weights = [saved[f"arr_{i}"] for i in range(4)]
            self.deploy(weights, int(saved["version"]), save=False)

    def fit(self, rounds, report=None):
        current = self.shared
        if report and self.specialists is None:
            report(0, "Training local specialists")
        self.prepare_specialists()
        if report:
            for c in self.clients:
                c.prepare_validation(self.specialists)
        for step in range(1, rounds+1):
            if report:
                report(step,"Training locally")
                time.sleep(.15)
            seed = SEED + 100 + 3*(self.version*ROUNDS + step)
            updates = [c.update(current,seed+i) for i,c in enumerate(self.clients)]
            if report:
                report(step,"Sending weights",updates)
                time.sleep(.2)
                report(step,"Averaging weights",updates)
                time.sleep(.15)
            current = fedavg(updates)
            if report:
                score = np.average([c.validate_shared(current) for c in self.clients],
                                   weights=[len(c.vy) for c in self.clients])
                report(step,"Sharing global model",updates,float(score))
                time.sleep(.2)
        return current

    def generate(self, rng, activity, varied=False):
        # Synthetic variant of an unseen, non-test flow. Keep packet counts and bytes consistent.
        i = rng.randrange(len(LABELS)) if activity=="Random" else LABELS.index(activity)
        if not varied and activity!="Random":
            return dict(activity=activity,features=self.guided[i].copy())
        source = self.pool if activity=="Random" else self.examples
        features = rng.choice(source[i]).copy()
        features["duration"] = round(features["duration"]*rng.uniform(.9,1.1)+rng.random()*1e-6,9)
        return dict(activity=LABELS[i],features=features)

    def predict(self, site, rows):
        hospital = self.clients[SITES.index(site)]
        x = encode(pd.DataFrame(rows))
        def results(model,attack=None):
            pred,confidence = classify(model,x,attack)
            return [dict(prediction=LABELS[i],confidence=float(p))
                    for i,p in zip(pred,confidence,strict=True)]
        local = results(hospital.baseline,hospital.attacks)
        if hospital.deployed is None:
            return local
        return [dict(**shared,before=before)
                for shared,before in zip(results(hospital.deployed),local,strict=True)]
