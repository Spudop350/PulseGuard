"""Replay recorded examples. No traffic generation and no training in this module."""
import csv
from io import StringIO

import numpy as np
import pandas as pd
from sklearn.metrics import confusion_matrix

from datasets import COLUMNS, LIMIT, MAX_FILE, keys, label_id, parse_csv
from model import FEATURES, LABELS, SEED, encode


def sample_frame(catalog):
    # Use every row in the reserved simulation pool exactly once, in a fixed shuffle.
    return catalog.data.loc[catalog.data.split == "simulation", COLUMNS].sample(
        frac=1, random_state=SEED).reset_index(drop=True)


def sample_csv(catalog):
    frame = sample_frame(catalog)
    frame["label"] = frame.label.map(dict(enumerate(LABELS)))
    return frame.to_csv(index=False, lineterminator="\n")


def read_batch(catalog, raw):
    if raw is None:
        return sample_frame(catalog), "Reserved flows"
    if not isinstance(raw, str) or not raw.strip() or len(raw.encode("utf-8")) > MAX_FILE:
        raise ValueError("Choose a nonempty UTF-8 CSV up to 4 MiB.")
    try:
        reader = csv.reader(StringIO(raw.lstrip("\ufeff")), strict=True)
        first = next(reader)
        if len(first) == 1:
            # An ordered list requests recorded examples. The names are never model inputs.
            labels = [] if first[0].strip().lower() in ("label","attack","activity") else [label_id(first[0])]
            for line in reader:
                if not line:
                    continue
                if len(line)!=1:
                    raise ValueError("Use one attack name per line.")
                labels.append(label_id(line[0]))
                if len(labels) > LIMIT:
                    raise ValueError("Use at most 30,000 rows.")
            if not labels:
                raise ValueError("Add at least one attack name.")
            sample = sample_frame(catalog)
            indices = {i: sample.index[sample.label == i].tolist() for i in range(len(LABELS))}
            used = [0] * len(LABELS)
            selected = []
            for label in labels:
                pool = indices[label]
                selected.append(pool[used[label] % len(pool)])
                used[label] += 1
            return sample.iloc[selected].reset_index(drop=True), "Scenario list"
    except (csv.Error, StopIteration) as exc:
        raise ValueError("Invalid CSV. Check the sample format.") from exc
    frame = parse_csv(raw, evaluation=True)
    reserved = catalog.data[catalog.data.split.isin(["test", "validation"])]
    blocked = keys(reserved).union(*catalog.fingerprints.values())
    if keys(frame) & blocked:
        raise ValueError("Remove training, validation and final test rows. Use separate evaluation flows.")
    return frame, "Uploaded flows"


def run_batch(model, catalog, raw):
    if model is None:
        raise ValueError("An accepted improved model is required.")
    frame, source = read_batch(catalog, raw)
    # Bound peak memory even for the maximum upload. Preserve input order.
    features = frame[FEATURES]
    probabilities = np.vstack([model.predict_proba(encode(features.iloc[i:i+2048]))
                               for i in range(0, len(frame), 2048)])
    predicted = probabilities.argmax(axis=1)
    actual = frame.label.to_numpy(dtype=int)
    correct = predicted == actual
    matrix = confusion_matrix(actual, predicted, labels=range(len(LABELS)))
    rows = [dict(id=i+1, activity=LABELS[t], prediction=LABELS[p],
                 confidence=float(probabilities[i,p]), correct=bool(correct[i]))
            for i,(t,p) in enumerate(zip(actual,predicted,strict=True))]
    report = dict(count=len(frame), source=source, accuracy=float(np.mean(correct)),
                  correct=int(correct.sum()), matrix=matrix.tolist(), detector="Improved global")
    # Save the exact features used, including repetitions for an ordered scenario list.
    export = frame.copy()
    export["label"] = [row["activity"] for row in rows]
    export.insert(0,"row",np.arange(1,len(frame)+1))
    export["prediction"] = [row["prediction"] for row in rows]
    export["correct"] = correct
    export["model_score"] = probabilities.max(axis=1)
    export["detector"] = report["detector"]
    return report, rows, export.to_csv(index=False,lineterminator="\n")

