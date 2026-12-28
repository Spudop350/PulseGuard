"""Checks for the isolated FedAvg dashboard. Run with python backend/test_improvement.py."""
import csv
import time
import unittest
from io import StringIO
from unittest.mock import patch

import numpy as np
import pandas as pd

import app as server
from datasets import Catalog
from improvement import Improvement, extra_epochs, test_partitions
from model import LABELS, ROUNDS, SITES, encode, parameters


class ImprovementTests(unittest.TestCase):
    def test_two_attack_samples(self):
        catalog = Catalog()
        for i, site in enumerate(SITES, 1):
            info = catalog.info[site]
            self.assertEqual(info["normal"], 6000)
            self.assertEqual(info["attackCounts"], {LABELS[i]:9000, LABELS[i+3]:9000})
            catalog.select(site, "upload", catalog.download(site), "sample.csv")
            self.assertEqual(catalog.info[site]["attackCounts"], info["attackCounts"])
        self.assertIsNone(catalog.issue())
        only_one = catalog.samples["A"].query("label != 4").to_csv(index=False)
        with self.assertRaisesRegex(ValueError, "two attack"):
            catalog.select("A", "upload", only_one, "single.csv")

    def test_thresholds(self):
        self.assertEqual([extra_epochs(f) for f in [0.0, .79999, .8, .89, .9, .90001, 1]],
                         [4, 4, 2, 2, 2, 0, 0])

    def test_hospital_ownership(self):
        catalog = Catalog()
        catalog.select("A","C")
        catalog.select("C","A")
        study = Improvement(catalog)
        self.assertEqual([c.attacks for c in study.clients],[(3,6),(2,5),(1,4)])
        for client in study.clients:
            self.assertEqual(set(client.vy),{0,*client.attacks})
            self.assertEqual(len(client.vy),2100)
        y = study.experiment.test[1]
        groups = test_partitions(y, study.clients)
        np.testing.assert_array_equal(np.sort(np.concatenate(list(groups.values()))),np.arange(len(y)))
        for client in study.clients:
            idx = groups[client.site]
            self.assertEqual(len(idx),3500)
            self.assertEqual(set(y[idx]),{0,*client.attacks})

    def test_workflow(self):
        http = server.app.test_client()
        post=lambda name, **kwargs: http.post("/api/improvement/"+name,json=kwargs)
        http.post("/api/reset",json={"scope":"setup"})
        self.assertEqual(post("check").status_code,409)
        self.assertEqual(post("simulate").status_code,409)
        self.assertEqual(post("batch").status_code,409)
        self.assertEqual(http.get("/api/improvement/results.csv").status_code,409)
        self.assertEqual(post("run").status_code,202)
        self.assertEqual(post("run").status_code,409)
        self.assertEqual(http.post("/api/dataset",json={"site":"A","source":"A"}).status_code,409)
        deadline=time.monotonic()+120
        while http.get("/api/state").json["study"]["running"]:
            self.assertLess(time.monotonic(),deadline)
            time.sleep(.05)
        study=server.study
        self.assertIsNone(server.study_status["error"])
        self.assertEqual(study.result["round"],ROUNDS)
        self.assertIsNone(study.experiment.specialists)
        self.assertIsNone(study.result["comparison"])
        self.assertEqual(post("compare").status_code,400)
        self.assertEqual(post("improve").status_code,400)
        self.assertEqual(post("simulate",target="A").status_code,409)
        self.assertEqual(post("batch",target="improved").status_code,409)
        before=[w.copy() for w in parameters(study.global_model)]
        for client in study.clients:
            for old, w in zip(before,parameters(client.baseline), strict=True):
                np.testing.assert_array_equal(old,w)
        # The validation decisions must work without any access to test records.
        test=study.experiment.test
        study.experiment.test=None
        checked=post("check").json
        self.assertEqual(checked["weakest"],["A"])
        self.assertEqual([r["epochs"] for r in checked["rows"]],[4,2,4])
        result=post("improve").json
        self.assertEqual(result["extraEpochs"],10)
        self.assertTrue(result["detectorReady"])
        self.assertEqual(result["weak"],3)
        self.assertGreater(result["extraSeconds"],0)
        self.assertEqual(post("improve").status_code,400)
        for row in result["rows"]:
            self.assertGreaterEqual(row["after"]["f1"],row["before"]["f1"])
        for old,new in zip(before,parameters(study.global_model),strict=True):
            np.testing.assert_array_equal(old,new)
        study.experiment.test=test
        final=post("compare").json["comparison"]
        self.assertEqual(final["before"]["count"],10500)
        self.assertEqual(final["after"]["count"],10500)
        self.assertGreater(final["rows"][2]["after"]["f1"],final["rows"][2]["before"]["f1"])
        for k in ["before","after"]:
            self.assertAlmostEqual(final[k]["accuracy"],np.mean([r[k]["accuracy"] for r in final["rows"]]))
        model = study.improved
        self.assertGreater(final["shared"]["improved"]["matrix"][3][3]/1500,.90)
        for name in ["global","shared","A","B","C"]:
            for endpoint in ["simulate","batch"]:
                self.assertEqual(post(endpoint,target=name).status_code,400)
        for activity in LABELS + ["Random attack"]:
            item=post("simulate",activity=activity).json
            x=encode(pd.DataFrame([item["features"]]))
            self.assertEqual(item["prediction"],LABELS[model.predict(x)[0]])
            self.assertAlmostEqual(item["confidence"],float(model.predict_proba(x).max()))
            if activity=="Random attack":
                self.assertNotEqual(item["activity"],"Normal")
        result=post("batch").json
        self.assertEqual(result["count"],4200)
        self.assertGreater(result["matrix"][3][3]/600,.90)
        sample=http.get("/api/improvement/flows.csv").get_data(as_text=True)
        raw=pd.read_csv(StringIO(sample))
        data=http.get("/api/improvement/batch").json["rows"]
        prediction=model.predict(encode(raw))
        self.assertEqual([r["prediction"] for r in data],[LABELS[p] for p in prediction])
        self.assertEqual(len(list(csv.DictReader(StringIO(http.get("/api/improvement/batch.csv").get_data(as_text=True))))),4200)
        # Duplicate flows with different truth labels must receive identical predictions.
        duplicate=raw.iloc[[2,2]].copy()
        duplicate["label"]=["Normal","Brute force"]
        self.assertEqual(post("batch",csv=duplicate.to_csv(index=False)).json["count"],2)
        rows=http.get("/api/improvement/batch").json["rows"]
        self.assertEqual(rows[0]["prediction"],rows[1]["prediction"])
        self.assertEqual(post("batch",csv="attack\nDoS\nBrute force\nDoS").json["count"],3)
        self.assertEqual([r["activity"] for r in http.get("/api/improvement/batch").json["rows"]],
                         ["DoS","Brute force","DoS"])
        self.assertEqual(post("batch",csv="label\nunknown").status_code,400)
        self.assertEqual(post("batch",csv=server.catalog.download("C")).status_code,400)
        self.assertEqual(post("simulate",activity="invalid").status_code,400)
        rows=list(csv.DictReader(StringIO(http.get("/api/improvement/results.csv").get_data(as_text=True))))
        self.assertEqual([r["hospital"] for r in rows],[*SITES,"Overall"])
        self.assertAlmostEqual(float(rows[-1]["test_accuracy_after"]),final["after"]["accuracy"])
        self.assertIsNone(server.fed)
        self.assertEqual(http.get("/api/history").json,[])
        # Force rejected and tied trial scores to cover both rollback paths.
        study.result=checked
        with patch("improvement.validate",side_effect=[{"f1":0.0}]*2+[checked["rows"][2]["before"]]+[{"f1":0.0}]*3):
            study.improve()
        self.assertEqual([r["decision"] for r in study.result["rows"]],["Restored","Restored","Restored"])
        self.assertTrue(all(m is study.global_model for m in study.selected.values()))
        self.assertEqual(study.result["retainedEpochs"],0)
        self.assertIsNone(study.improved)
        self.assertEqual(http.post("/api/dataset",json={"site":"A","source":"B"}).status_code,200)
        self.assertEqual(http.get("/api/state").json["study"]["stage"],"new")
        self.assertEqual(http.get("/api/improvement/batch").status_code,409)
        self.assertEqual(post("run").status_code,400)
        http.post("/api/reset",json={"scope":"setup"})


if __name__ == "__main__":
    unittest.main(verbosity=2)
