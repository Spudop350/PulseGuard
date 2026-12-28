"""Separate plain FedAvg experiment. The original dashboard's models stay untouched."""
from copy import deepcopy
import csv
from io import StringIO
from time import perf_counter

import numpy as np
import pandas as pd
from sklearn.metrics import f1_score

from model import (Federation, LABELS, ROUNDS, SITES, SharedDetector, encode,
                   evaluate, fedavg, parameters)


# Keep the local update modest when a client has never seen two attack types.
LOCAL_STEP = 0.20


def extra_epochs(f1):
    if f1 > 0.90:
        return 0
    if f1 >= 0.80:
        return 2
    return 4


def measure(actual, predicted, labels):
    # The seven-class prediction is unrestricted. Wrong-class answers are misses.
    return dict(count=len(actual), accuracy=float(np.mean(actual == predicted)),
                f1=float(f1_score(actual, predicted, labels=labels,
                                  average="macro", zero_division=0)))


def validate(client, model):
    return measure(client.vy, model.predict(client.vx), [0, *client.attacks])


class LocalDetector:
    """Calibrate one specialist's operating point using only its local validation rows."""
    def __init__(self, model, client):
        self.model = model
        self.attacks = client.attacks
        p = model.predict_proba(client.vx)
        def objective(factor):
            adjusted = p.copy()
            adjusted[:, self.attacks] *= factor
            return measure(client.vy, adjusted.argmax(axis=1), [0,*self.attacks])["f1"]
        # A small predetermined grid, with no adjustment preferred on ties.
        self.factor = max((1.0, .75, 1.5, .5, 2.0), key=objective)

    def predict_proba(self, x):
        p = self.model.predict_proba(x)
        p[:, self.attacks] *= self.factor
        return p / p.sum(axis=1, keepdims=True)

    def predict(self, x):
        return self.predict_proba(x).argmax(axis=1)


def adapt(client, global_model, epochs):
    """Return an independent candidate and the time spent on its local updates."""
    start = perf_counter()
    candidate = deepcopy(global_model)
    for epoch in range(epochs):
        before = [layer.copy() for layer in parameters(candidate)]
        # Reuse the same local training method without modifying the baseline.
        client.train_epoch(ROUNDS + epoch, model=candidate)
        for layer, prior in zip(parameters(candidate), before, strict=True):
            layer[:] = prior + LOCAL_STEP * (layer - prior)
    return candidate, perf_counter() - start


def test_partitions(labels, clients):
    """Give each site its two attacks and a disjoint third of normal rows."""
    normals = np.flatnonzero(labels == 0)
    return {
        c.site: np.concatenate((normals[i::len(clients)], np.flatnonzero(np.isin(labels, c.attacks))))
        for i, c in enumerate(clients)
    }


def simulate_flow(experiment, activity, model, name, rng):
    if activity == "Random attack":
        activity = rng.choice(LABELS[1:])
    if activity not in LABELS:
        raise ValueError("Choose a recorded scenario.")
    # The choice selects a reserved example. Only its features go to inference.
    row = rng.choice(experiment.pool[LABELS.index(activity)]).copy()
    probabilities = model.predict_proba(encode(pd.DataFrame([row])))[0]
    predicted = int(probabilities.argmax())
    return dict(activity=activity, detector=name, prediction=LABELS[predicted],
                confidence=float(probabilities[predicted]), features=row)


class Improvement:
    def __init__(self, catalog):
        # Own client objects, independent of the main dashboard.
        # The experiment only uses the test arrays when compare() is requested.
        self.experiment = Federation(catalog)
        self.clients = self.experiment.clients
        self.result = dict(stage="new", rows=[], comparison=None, detectorReady=False)
        self.selected = {}
        self.locals = {}
        self.improved = None

    def train(self, on_round=None):
        if self.result["stage"] != "new":
            raise ValueError("Start a new experiment to retrain FedAvg.")
        start = perf_counter()
        for step in range(ROUNDS):
            updates = []
            for client in self.clients:
                # All networks initialize with the same seed and feature layout.
                # Every subsequent round starts with the previous FedAvg weights.
                client.train_epoch(step)
                if step == 0:
                    self.locals[client.site] = deepcopy(client.baseline)
                updates.append((client.n, parameters(client.baseline)))
            weights = fedavg(updates)
            for client in self.clients:
                client.baseline = client.with_weights(weights)
            if on_round:
                on_round(step + 1)
        self.global_model = self.clients[0].baseline
        self.result.update(stage="trained", seconds=perf_counter() - start,
                           round=ROUNDS, total=ROUNDS)

    def check(self):
        if self.result["stage"] != "trained":
            raise ValueError("Run FedAvg first.")
        rows = []
        for c in self.clients:
            before = validate(c, self.global_model)
            rows.append(dict(site=c.site, attack=c.specialty, before=before,
                             epochs=extra_epochs(before["f1"])))
        lowest = min(r["before"]["f1"] for r in rows)
        self.result.update(stage="checked", rows=rows,
                           weakest=[r["site"] for r in rows if r["before"]["f1"] == lowest],
                           weak=sum(r["epochs"] > 0 for r in rows))

    def improve(self):
        if self.result["stage"] != "checked":
            raise ValueError("Check hospital performance before extra training.")
        start = perf_counter()
        self.experiment.prepare_specialists()
        specialist_time = perf_counter() - start
        experts = self.experiment.specialists
        chosen, rows, updates = {}, [], []
        for c, row in zip(self.clients, self.result["rows"], strict=True):
            baseline = row["before"]
            chosen[c.site] = self.global_model
            if not row["epochs"]:
                rows.append(dict(**row, after=baseline, candidate=None, decision="Skipped", seconds=0.0))
                updates.append((c.n, parameters(self.global_model)))
                continue
            network, duration = adapt(c, self.global_model, row["epochs"])
            candidate = LocalDetector(SharedDetector(network, experts), c)
            trial = validate(c, candidate)
            keep = trial["f1"] > baseline["f1"]
            if keep:
                chosen[c.site] = candidate
            updates.append((c.n, parameters(network if keep else self.global_model)))
            rows.append(dict(**row, candidate=trial, factor=candidate.factor, after=trial if keep else baseline,
                             decision="Kept" if keep else "Restored", seconds=duration))
        self.selected = chosen
        # One model for all unknown flows. No routing by scenario, label or hospital.
        before_merge = perf_counter()
        merged = self.clients[0].with_weights(fedavg(updates))
        candidate = SharedDetector(merged, experts)
        merge_time = perf_counter() - before_merge
        baseline = float(np.mean([r["before"]["f1"] for r in rows]))
        score = float(np.mean([validate(c, candidate)["f1"] for c in self.clients]))
        accepted = any(r["decision"] == "Kept" for r in rows) and score > baseline
        self.improved = candidate if accepted else None
        self.result.update(stage="improved", rows=rows, detectorReady=accepted,
                           validationBefore=baseline, validationAfter=score,
                           specialistSeconds=specialist_time,
                           extraSeconds=specialist_time+merge_time+sum(r["seconds"] for r in rows),
                           extraEpochs=sum(r["epochs"] for r in rows),
                           retainedEpochs=sum(r["epochs"] for r in rows if r["decision"] == "Kept"))

    def compare(self):
        if self.result["stage"] != "improved":
            raise ValueError("Complete the validation decisions before final testing.")
        x, y = self.experiment.test
        indices = test_partitions(y, self.clients)
        base = self.global_model.predict(x)
        personalized = np.empty_like(base)
        rows = []
        for c in self.clients:
            mask = indices[c.site]
            after = self.selected[c.site].predict(x)
            personalized[mask] = after[mask]
            labels = [0, *c.attacks]
            rows.append(dict(site=c.site, attack=c.specialty,
                             before=measure(y[mask], base[mask], labels),
                             after=measure(y[mask], after[mask], labels),
                             allTraffic=float(np.mean(y == after))))
        # The pooled metric counts each record once. The secondary stress check
        # instead asks how each copy handles the complete seven-class mix.
        # Evaluate the actual deployed model and its component baselines on all
        # seven classes. No per-row decisions depend on the test labels.
        test = self.experiment.test
        shared = dict(local={c.site:evaluate(self.locals[c.site],test,0,c.attacks)
                             for c in self.clients},
                      fedavg=evaluate(self.global_model,test,1),
                      withTrees=evaluate(SharedDetector(self.global_model,self.experiment.specialists),test,1),
                      improved=evaluate(self.improved,test,2) if self.improved is not None else None)
        self.result.update(stage="compared", comparison=dict(shared=shared,
            rows=rows, before=measure(y, base, range(len(LABELS))),
            after=measure(y, personalized, range(len(LABELS))),
            allTraffic=float(np.mean([r["allTraffic"] for r in rows]))))

    def simulate(self, activity, rng):
        if self.improved is None:
            raise ValueError("A validated improved model is required.")
        return simulate_flow(self.experiment, activity, self.improved, "Improved global", rng)

    def export(self):
        """One row per client with decisions and held-out results, plus the pooled scores."""
        s = self.result
        summary = s["comparison"]
        if summary is None:
            raise ValueError("Compare the two approaches first.")
        output = StringIO()
        writer = csv.writer(output)
        writer.writerow(["hospital", "specialty", "validation_f1_before", "validation_f1_trial",
                         "validation_f1_retained", "decision", "extra_epochs_attempted",
                         "extra_epochs_retained", "extra_training_seconds", "test_rows",
                         "test_accuracy_before", "test_accuracy_after", "test_macro_f1_before",
                         "test_macro_f1_after", "all_traffic_accuracy_after",
                         "fedavg_training_seconds", "total_training_seconds"])
        for v, t in zip(s["rows"], summary["rows"], strict=True):
            kept = v["epochs"] if v["decision"] == "Kept" else 0
            writer.writerow([v["site"], v["attack"], v["before"]["f1"],
                             v["candidate"]["f1"] if v["candidate"] else "",
                             v["after"]["f1"], v["decision"], v["epochs"], kept, v["seconds"],
                             t["before"]["count"], t["before"]["accuracy"], t["after"]["accuracy"],
                             t["before"]["f1"], t["after"]["f1"], t["allTraffic"], "", ""])
        writer.writerow(["Overall", "", "", "", "", "", s["extraEpochs"], s["retainedEpochs"],
                         s["extraSeconds"], summary["before"]["count"], summary["before"]["accuracy"],
                         summary["after"]["accuracy"], summary["before"]["f1"], summary["after"]["f1"],
                         summary["allTraffic"], s["seconds"], s["seconds"] + s["extraSeconds"]])
        return output.getvalue()

