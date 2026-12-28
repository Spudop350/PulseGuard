"""Local teaching server. Run from Windows with start.cmd."""
import math
import random
from threading import Thread, RLock
from time import time
from flask import Flask, Response, request, jsonify, send_from_directory
from werkzeug.exceptions import HTTPException
from model import (Federation, LABELS, SITES, FEATURES, PROTOCOLS, STATES,
                   NUM, ROOT, ROUNDS, LOCAL_EPOCHS)
from datasets import Catalog
from improvement import Improvement
from batch import run_batch, sample_csv

app = Flask(__name__,static_folder=str(ROOT/"frontend"/"dist"),static_url_path="")
app.config.update(MAX_CONTENT_LENGTH=6*1024*1024,TRUSTED_HOSTS=["127.0.0.1","localhost"])
lock = RLock()
rng = random.Random(57)
catalog = Catalog()
fed = None
checkpoint = ROOT/"data"/"trained-global.npz"


def empty_setup():
    return dict(running=False,ready=False,epoch=0,total=LOCAL_EPOCHS,
                error=None,scores=[None]*3,issue=catalog.issue())


setup = empty_setup()
events = []
serial = 0

def fresh():
    if fed is None:
        return dict(running=False,round=0,total=ROUNDS,phase="Awaiting local training",
                    curve=[],error=None,clients=[])
    return dict(running=False,round=0,total=ROUNDS,phase="Local models active",curve=[],error=None,
                clients=[dict(hospital=c.site,n=c.n,accuracy=setup["scores"][i],status="Local model") for i,c in enumerate(fed.clients)])

training = fresh()

study = None
study_rng = random.Random(147)
study_status = dict(running=False, round=0, total=ROUNDS, error=None, latest=None, batch=None)
batch_data = None
batch_serial = 0


def clear_study():
    global study, batch_data
    study = None
    batch_data = None
    study_status.update(running=False, round=0, error=None, latest=None, batch=None)


def study_state():
    result = study.result if study is not None else dict(stage="new", rows=[], comparison=None)
    return {**result, **study_status}


def study_progress(step):
    with lock:
        study_status.update(round=step)


def study_worker():
    global study
    try:
        candidate = Improvement(catalog)
        candidate.train(study_progress)
        with lock:
            study = candidate
            study_status.update(running=False)
    except Exception:
        app.logger.exception("FedAvg experiment failed")
        with lock:
            study_status.update(running=False, error="FedAvg failed. Check the training data.")


@app.get("/api/improvement/results.csv")
def improvement_csv():
    with lock:
        if study is None or study.result["stage"] != "compared":
            return jsonify(error="Compare the models first."), 409
        return Response(study.export(), mimetype="text/csv",
                        headers={"Content-Disposition": "attachment; filename=Hospital-Improvement.csv",
                                 "Cache-Control": "no-store"})


@app.get("/api/improvement/flows.csv")
def batch_sample():
    with lock:
        return Response(sample_csv(catalog), mimetype="text/csv",
                        headers={"Content-Disposition": "attachment; filename=Recorded-flows.csv"})


@app.get("/api/improvement/batch")
@app.get("/api/improvement/batch.csv")
def last_batch():
    with lock:
        if batch_data is None:
            return jsonify(error="Run auto-detection first."), 409
        if request.path.endswith(".csv"):
            return Response(batch_data[2], mimetype="text/csv",
                            headers={"Content-Disposition": "attachment; filename=Attack-results.csv",
                                     "Cache-Control": "no-store"})
        return jsonify(summary=batch_data[0], rows=batch_data[1])


@app.post("/api/improvement/<action>")
def improvement(action):
    global batch_data, batch_serial
    body = payload()
    with lock:
        if study_status["running"]:
            return jsonify(error="Wait for FedAvg to finish."), 409
        if action == "run":
            if setup["running"] or training["running"]:
                return jsonify(error="Wait for the active training to finish."), 409
            if catalog.issue():
                raise ValueError(catalog.issue())
            clear_study()
            study_status.update(running=True)
            Thread(target=study_worker, daemon=True).start()
            return jsonify(study_state()), 202
        if action in ("simulate","batch"):
            if study is None or study.improved is None:
                return jsonify(error="Complete the improvement step and validate the improved model first."), 409
            if body.get("target","improved") != "improved":
                raise ValueError("Auto-detection only uses the improved global model.")
            if action == "batch":
                batch_data = run_batch(study.improved, catalog, body.get("csv"))
                batch_serial += 1
                batch_data[0]["id"] = batch_serial
                study_status.update(batch=batch_data[0])
                return jsonify(batch_data[0])
            result = study.simulate(body.get("activity", "Random attack"), study_rng)
            study_status.update(latest=result)
            return jsonify(result)
        if study is None:
            return jsonify(error="Run FedAvg first."), 409
        actions = {"check": study.check, "improve": study.improve, "compare": study.compare}
        if action not in actions:
            raise ValueError("Unknown experiment action.")
        actions[action]()
        return jsonify(study_state())


def append_event(record, hospital, stamp, result, sample=False):
    global serial
    serial += 1
    e = dict(**record, **result, id=serial, hospital=hospital, time=stamp,
             version=fed.version, sample=sample,specialty=catalog.info[hospital]["attack"])
    events.insert(0,e)
    return e

def demo():
    # A simulated 30-minute history. Every point comes from model inference.
    now = int(time()*1000)
    batch = []
    for minute in reversed(range(30)):
        for _ in range(rng.randint(3,19)):
            activity = rng.choices(LABELS,weights=[75,5,5,4,4,4,3])[0]
            batch.append((fed.generate(rng,activity,True),rng.choice(SITES),
                          now-minute*60000-rng.randrange(60000)))
    batch.sort(key=lambda item:item[2])
    # Group inference by hospital without changing the order of events.
    results = {}
    for site in SITES:
        rows = [record["features"] for record,h,_ in batch if h == site]
        if rows:
            results[site] = iter(fed.predict(site, rows))
    for item in batch:
        append_event(*item, next(results[item[1]]), sample=True)

def local_report(epoch, scores):
    with lock:
        setup.update(epoch=epoch,scores=scores)


def local_worker():
    global fed,training
    try:
        candidate=Federation(catalog,checkpoint)
        candidate.fit_local(local_report)
        with lock:
            fed=candidate
            training=fresh()
            setup.update(running=False,ready=True)
    except Exception:
        app.logger.exception("Local training failed")
        with lock:
            fed=None
            setup.update(running=False,ready=False,error="Training failed. Check the CSVs and try again.")


def metrics():
    if fed is None:
        return dict(version=0,local={},shared=None,saved=False,specialties={})
    return fed.metrics()


@app.get("/api/sample/<site>")
def sample(site):
    if site not in list(SITES):
        raise ValueError("Unknown sample.")
    return Response(catalog.download(site),mimetype="text/csv",
                    headers={"Content-Disposition":f"attachment; filename=Hospital-{site}.csv"})


@app.post("/api/dataset")
def choose_dataset():
    body=payload()
    with lock:
        if setup["running"] or study_status["running"] or fed is not None:
            return jsonify(error="Start a new setup before changing datasets."),409
        site=body.get("site")
        catalog.select(site,body.get("source"),body.get("csv"),body.get("filename"))
        clear_study()
        setup.update(empty_setup())
        return jsonify(catalog.info[site])


@app.post("/api/local/train")
def start_local():
    payload()
    with lock:
        if setup["running"] or study_status["running"] or fed is not None:
            return jsonify(error="Local training already started."),409
        if setup["issue"]:
            raise ValueError(setup["issue"])
        setup.update(empty_setup())
        setup.update(running=True)
        Thread(target=local_worker,daemon=True).start()
        return jsonify(setup),202


def stats():
    normal = sum(e["prediction"]=="Normal" for e in events)
    correct_attacks = sum(e["prediction"] != "Normal" and e["prediction"] == e["activity"] for e in events)
    return dict(total=len(events),normal=normal,suspicious=len(events)-normal,
                attacks=correct_attacks,hospitals=len(SITES))

@app.get("/")
def home():
    return send_from_directory(app.static_folder,"index.html")

@app.errorhandler(HTTPException)
def failure(e):
    return jsonify(error=e.description),e.code

def payload():
    result = request.get_json()
    if not isinstance(result,dict):
        raise ValueError("Expected a JSON object.")
    return result

@app.errorhandler(ValueError)
def invalid(e):
    return jsonify(error=str(e)),400

@app.get("/api/state")
def state():
    with lock:
        return jsonify(events=events,metrics=metrics(),training=training,stats=stats(),study=study_state(),
                       setup=dict(**setup,clients=list(catalog.info.values())))

@app.get("/api/stats")
def summary():
    with lock:
        return jsonify(stats())

@app.get("/api/history")
def history():
    with lock:
        return jsonify(events)

@app.get("/api/metrics")
def performance():
    with lock:
        return jsonify(metrics())

@app.post("/api/reset")
def reset():
    global training,fed,setup,catalog
    action = payload().get("scope", "local")
    if action not in ("local", "history", "setup"):
        raise ValueError("Invalid reset scope.")
    with lock:
        if setup["running"] or (training["running"] and action!="history") or (study_status["running"] and action=="setup"):
            return jsonify(error="Wait for the training run to finish."),409
        if action=="setup":
            clear_study()
            catalog=Catalog()
            fed=None
            setup=empty_setup()
            training=fresh()
        if action == "local" and fed is not None:
            fed.restore_local()
            training = fresh()
        events.clear()
        return jsonify(stats())

@app.post("/api/demo")
def example():
    payload()
    with lock:
        if fed is None:
            return jsonify(error="Train the hospitals first."),409
        if events:
            return jsonify(error="Reset history before loading a sample."),409
        demo()
        return jsonify(stats())

@app.post("/api/generate")
def generate():
    body=payload()
    activity = body.get("activity")
    if activity not in LABELS+["Random"]:
        raise ValueError("Choose a valid scenario.")
    with lock:
        if fed is None:
            return jsonify(error="Train the hospitals first."),409
        return jsonify(fed.generate(rng,activity,body.get("varied") is True))

@app.post("/api/predict")
def predict():
    body = payload()
    f,site,activity = body.get("features"),body.get("hospital"),body.get("activity","Custom")
    if site not in list(SITES) or activity not in LABELS+["Custom"]:
        raise ValueError("Invalid hospital or scenario.")
    if isinstance(f,dict) and "src_port" not in f:
        f = dict(f,src_port=0)
    if not isinstance(f,dict) or set(f)!=set(FEATURES):
        raise ValueError("Supply one complete feature vector.")
    if f["proto"] not in PROTOCOLS or f["conn_state"] not in STATES:
        raise ValueError("Invalid protocol or connection state.")
    for k in NUM+["src_port"]:
        x = f[k]
        if type(x) not in (int,float) or not 0<=x<=1e16 or not math.isfinite(x):
            raise ValueError("Invalid numeric feature: "+k)
    if any(f[k]>65535 or int(f[k])!=f[k] for k in ("src_port","dst_port")):
        raise ValueError("Invalid port.")
    with lock:
        if fed is None:
            return jsonify(error="Train the hospitals first."),409
        result = fed.predict(site,[f])[0]  # never pass scenario metadata to the classifier
        return jsonify(append_event(dict(activity=activity,features=f),site,int(time()*1000),result))

def report(step,phase,updates=None,score=None):
    with lock:
        training.update(round=step,phase=phase)
        for i,c in enumerate(training["clients"]):
            c["status"] = "Waiting for server" if phase=="Averaging weights" else phase
            if updates:
                c["accuracy"] = updates[i][2]
        if score is not None:
            training["curve"].append(dict(round=step,accuracy=score))

def worker():
    try:
        updated = fed.fit(ROUNDS,report)
        with lock:
            fed.deploy(updated, fed.version+1)
            training.update(phase="Global model deployed",running=False)
            for c in training["clients"]:
                c["status"]="Updated"
    except Exception:
        app.logger.exception("Training failed")
        with lock:
            training.update(running=False,phase="Stopped",error="Training failed. See server log.")

@app.post("/api/resume")
def resume():
    global training
    payload()
    with lock:
        if fed is None:
            return jsonify(error="Train the hospitals first."),409
        if training["running"] or fed.version or not fed.saved or not fed.path.is_file():
            return jsonify(error="No global model available to load right now."),409
        fed.resume()
        training = fresh()
        training.update(phase="Saved global model loaded")
        for c in training["clients"]:
            c.update(status="Updated",accuracy=None)
        return jsonify(metrics())

@app.post("/api/train")
def train():
    global training
    payload()
    with lock:
        if fed is None:
            return jsonify(error="Train the hospitals first."),409
        if training["running"] or study_status["running"]:
            return jsonify(error="Training already in progress."),409
        training = fresh()
        training.update(running=True,phase="Starting")
        Thread(target=worker,daemon=True).start()
        return jsonify(training),202

@app.get("/api/training")
def progress():
    with lock:
        return jsonify(training)

if __name__=="__main__":
    app.run(host="127.0.0.1",port=5050,debug=False)
