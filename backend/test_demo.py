"""Run with python backend/test_demo.py. No changes to the saved model."""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import time
import numpy as np
import pandas as pd
from model import (DATA, FEATURES, LABELS, ROUNDS, SITES, fedavg, parameters,
                   Federation, tree_evidence, split_xy)
from datasets import Catalog, COLUMNS
import app as server
from app import app

class DemoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        server.checkpoint = Path(cls.temp.name)/"test.npz"
        cls.http = app.test_client()
        post = cls.http.post
        assert post("/api/train",json={}).status_code==409
        assert post("/api/generate",json={"activity":"DoS"}).status_code==409
        assert post("/api/demo",json={}).status_code==409
        assert not cls.http.get("/api/state").json["setup"]["ready"]
        sample=cls.http.get("/api/sample/A").get_data(as_text=True)
        assert post("/api/dataset",json=dict(site="A",source="upload",filename="sample.csv",csv=sample)).json["n"]==24000
        assert post("/api/dataset",json=dict(site="A",source="upload",filename="wrong.csv",csv="a,b")).status_code==400
        assert post("/api/dataset",json=dict(site="A",source="B")).json["attack"]=="Port scanning + OS fingerprinting"
        assert post("/api/local/train",json={}).status_code==400
        assert post("/api/dataset",json=dict(site="B",source="A")).json["attack"]=="DoS + DDoS"
        assert not cls.http.get("/api/state").json["setup"]["issue"]
        post("/api/reset",json={"scope":"setup"})
        with patch("model.time"):
            assert post("/api/local/train",json={}).status_code==202
            assert post("/api/local/train",json={}).status_code==409
            assert post("/api/dataset",json=dict(site="A",source="B")).status_code==409
            deadline=time.monotonic()+300
            while cls.http.get("/api/state").json["setup"]["running"]:
                assert time.monotonic()<deadline
                time.sleep(.1)
        assert cls.http.get("/api/state").json["setup"]["ready"]
        global fed
        fed = server.fed

    def setUp(self):
        self.http.post("/api/reset",json={})

    def test_fixed_examples(self):
        for i,activity in enumerate(LABELS):
            sample=self.http.post("/api/generate",json=dict(activity=activity)).json
            self.assertEqual(sample,self.http.post("/api/generate",json=dict(activity=activity)).json)
            for j,h in enumerate(SITES,1):
                e=self.http.post("/api/predict",json={**sample,"hospital":h}).json
                self.assertIn(e["prediction"],["Normal",LABELS[j],LABELS[j+3]])
                self.assertEqual(e["prediction"]==activity,i in [0,j,j+3])

    def test_splits(self):
        d = pd.read_csv(DATA)
        self.assertFalse(d.duplicated(FEATURES).any())
        self.assertEqual(len(d[d.split=="test"]),10500)
        for i,c in enumerate(fed.clients):
            self.assertEqual(pd.Series(c.y).value_counts().to_dict(),{0:6000,i+1:9000,i+4:9000})
            self.assertEqual(c.n,24000)

    def test_csv_boundaries(self):
        catalog=Catalog()
        f=catalog.samples["A"]
        test=catalog.data.query("split=='test' and label==1")[COLUMNS].iloc[:1]
        with self.assertRaisesRegex(ValueError,"reserved"):
            catalog.select("A","upload",pd.concat([f,test]).to_csv(index=False),"leak.csv")
        with self.assertRaises(ValueError):
            catalog.select("B","upload",f.assign(dst_port=80000).to_csv(index=False),"invalid.csv")
        catalog.select("A","upload",catalog.download("B"),"scans.csv")
        catalog.select("B","A")
        self.assertIsNone(catalog.issue())
        other=Federation(catalog,server.checkpoint)
        self.assertNotEqual(other.digest,fed.digest)
        self.assertEqual(other.clients[0].attacks,(2,5))
        self.assertEqual(other.clients[1].attacks,(1,4))
        with patch("model.time"):
            other.fit_local()
        self.assertEqual(other.predict("A",[other.guided[2]])[0]["prediction"],"Port scanning")
        self.assertEqual(other.predict("B",[other.guided[1]])[0]["prediction"],"DoS")
        other.prepare_specialists()
        self.assertEqual([entry[0] for entry in other.specialists], [(2,5),(1,4),(3,6)])
        for site, (attack, forest, prior) in zip(other.clients, other.specialists, strict=True):
            np.testing.assert_array_equal(forest.classes_, [0,*site.attacks])
            self.assertEqual(attack,site.attacks)
            np.testing.assert_allclose(prior,np.log(1.5))
        x = other.clients[0].vx
        np.testing.assert_allclose(tree_evidence(other.specialists, x),
                                   tree_evidence(reversed(other.specialists), x))

    def test_fedavg(self):
        weights = parameters(fed.clients[0].baseline)
        first = [np.ones_like(p) for p in weights]
        second = [p*5 for p in first]
        result = fedavg([(1,first,0),(3,second,0)])
        for p in result:
            np.testing.assert_allclose(p,4)

    def test_demo_uses_local_models(self):
        self.http.post("/api/demo",json={})
        events = self.http.get("/api/history").json
        for h in SITES:
            group = [e for e in events if e["hospital"]==h]
            self.assertTrue(group)
            expected = fed.predict(h,[e["features"] for e in group])
            for actual,result in zip(group,expected,strict=True):
                self.assertEqual(actual["version"],0)
                self.assertEqual(actual["prediction"],result["prediction"])
                self.assertAlmostEqual(actual["confidence"],result["confidence"])

    def test_lifecycle(self):
        post = self.http.post
        def same_flow():
            return [post("/api/predict", json={**sample,"hospital":h}).json for h in SITES]
        sample = post("/api/generate",json={"activity":"Port scanning"}).json
        prior = same_flow()
        self.assertTrue(all(e["version"]==0 and "before" not in e for e in prior))
        self.assertGreater(len(set(e["prediction"] for e in prior)),1)
        self.assertIsNone(self.http.get("/api/metrics").json["shared"])
        snapshots = [[p.copy() for p in parameters(c.baseline)] for c in fed.clients]
        # Skip only the animation pauses. All training and averaging still run.
        with patch("model.time") as timer:
            timer.sleep.return_value = None
            self.assertEqual(post("/api/train",json={}).status_code,202)
            self.assertEqual(post("/api/train",json={}).status_code,409)
            self.assertEqual(post("/api/reset",json={}).status_code,409)
            self.assertTrue(all(e["version"]==0 for e in same_flow()))
            deadline = time.monotonic()+300
            while self.http.get("/api/training").json["running"]:
                self.assertLess(time.monotonic(),deadline)
                time.sleep(.05)
        state = self.http.get("/api/state").json
        self.assertIsNone(state["training"]["error"])
        self.assertEqual(len(state["training"]["curve"]),ROUNDS)
        self.assertEqual(state["metrics"]["shared"]["count"],10500)
        # Compare both classifiers on the same reserved rows, including false alarms.
        shared = state["metrics"]["shared"]
        matrix = np.array(shared["matrix"])
        plain = np.array(shared["fedavg"]["matrix"])
        np.testing.assert_array_equal(matrix.sum(axis=1), [1500]*7)
        np.testing.assert_array_equal(plain.sum(axis=1), [1500]*7)
        self.assertGreater(matrix[3,3], plain[3,3] + 300)
        self.assertGreater(matrix[3,3] / 1500, .90)
        self.assertGreater(matrix[3,3] / matrix[:,3].sum(), .80)
        self.assertGreater(matrix[0,0] / 1500, .80)
        self.assertGreaterEqual(matrix[1,1],plain[1,1])
        self.assertGreater(matrix[2,2] / 1500, .99)
        self.assertGreater(shared["accuracy"],shared["fedavg"]["accuracy"])
        vx,vy=split_xy(server.catalog.data.query("split=='validation'"))
        proba=fed.clients[0].deployed.predict_proba(vx)
        np.testing.assert_allclose(proba.sum(axis=1),1)
        self.assertAlmostEqual(state["training"]["curve"][-1]["accuracy"],
                               np.mean(proba.argmax(axis=1)==vy))
        self.assertTrue(all(e["version"]==0 for e in state["events"]))
        after = same_flow()
        # Supplying a different scenario must not change the shared classification.
        relabeled=post("/api/predict",json={**sample,"activity":"Brute force","hospital":"A"}).json
        for key in ["prediction","confidence"]:
            self.assertEqual(after[0][key],relabeled[key])
        for i,c in enumerate(fed.clients):
            self.assertEqual(after[i]["version"],1)
            self.assertEqual(after[i]["features"],prior[i]["features"])
            for k in ["prediction","confidence"]:
                self.assertEqual(after[i]["before"][k],prior[i][k])
                self.assertEqual(after[i][k],after[0][k])
            for original,now in zip(snapshots[i],parameters(c.baseline),strict=True):
                np.testing.assert_array_equal(original,now)
            self.assertIsNot(c.deployed,c.baseline)
            for label,row in zip(LABELS,fed.guided,strict=True):
                self.assertEqual(fed.predict(c.site,[row])[0]["prediction"],label)
        post("/api/reset", json={"scope":"history"})
        self.assertEqual(fed.version,1)
        post("/api/reset",json={})
        self.assertEqual(fed.version,0)
        self.assertIsNone(fed.shared)
        self.assertEqual(self.http.get("/api/history").json,[])
        self.assertEqual([e["confidence"] for e in same_flow()],[e["confidence"] for e in prior])
        self.assertEqual(post("/api/resume",json={}).status_code,200)
        self.assertEqual(same_flow()[0]["confidence"],after[0]["confidence"])
        # A fresh server has no cached trees. Restore from the same local splits.
        reloaded = Federation(server.catalog, server.checkpoint)
        reloaded.fit_local()
        reloaded.resume()
        self.assertEqual(reloaded.global_score,shared)

    def test_model_and_history(self):
        post = self.http.post
        self.assertEqual(post("/api/reset",json={}).json["total"],0)
        for name in LABELS+["Random"]:
            sample = post("/api/generate",json=dict(activity=name)).json
            sample["hospital"]="A"
            a = post("/api/predict",json=sample).json
            sample["activity"]="Custom"
            b = post("/api/predict",json=sample).json
            self.assertEqual(a["prediction"],b["prediction"])
            self.assertEqual(a["confidence"],b["confidence"])
            self.assertIn(a["prediction"],LABELS)
            self.assertEqual(a["version"],fed.version)
        self.assertEqual(self.http.get("/api/stats").json["total"],16)
        self.assertEqual(len(self.http.get("/api/history").json),16)
        sample["features"]["duration"]=-1
        self.assertEqual(post("/api/predict",json=sample).status_code,400)
        self.assertEqual(post("/api/generate",json={"activity":"other"}).status_code,400)

if __name__=="__main__":
    unittest.main(verbosity=2)
