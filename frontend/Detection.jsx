import React, { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Upload,
  Play,
  ShieldCheck,
  LoaderCircle,
  CheckCircle,
  CircleAlert,
  FileSpreadsheet,
} from "lucide-react";
import "./detection.css";

const labels = ["Normal", "DoS", "Port scanning", "Brute force"];
const number = (n) => n.toLocaleString("en");
const pct = (x) => (x == null ? "—" : (100 * x).toFixed(2) + "%");
const rate = (n, d) => (d ? n / d : null);
const sum = (values) => values.reduce((a, b) => a + b, 0);
function stats(m, i = 3) {
  const hits = m.matrix[i][i];
  const count = sum(m.matrix[i]);
  const flags = sum(m.matrix.map((row) => row[i]));
  return {
    hits,
    count,
    recall: rate(hits, count),
    precision: rate(hits, flags),
    f1: rate(2 * hits, flags + count),
  };
}

export function StageChart({ models, specialties, firstRound = false }) {
  const [site, setSite] = useState(
    Object.keys(specialties).find((h) => specialties[h] === "Brute force") ||
      "C",
  );
  const [topic, setTopic] = useState(3);
  if (!models?.improved) return null;
  const stages = [
    { name: "Local " + site, score: models.local[site], color: "#b59bff" },
    { name: "FedAvg", score: models.fedavg, color: "#68afff" },
    { name: "Improved", score: models.improved, color: "#42dbb3" },
  ];
  return (
    <section className="stageCompare">
      <div className="studyLine">
        <h3>Before FedAvg, after FedAvg and improved</h3>
        <select
          aria-label="Local model before FedAvg"
          value={site}
          onChange={(e) => setSite(e.target.value)}
        >
          {Object.keys(specialties).map((h) => (
            <option key={h} value={h}>
              Hospital {h} · {specialties[h]}
            </option>
          ))}
        </select>
      </div>
      <p>
        All three models classify the same {number(models.fedavg.count)} test
        flows. The first bar uses Hospital {site}’s local network{" "}
        {firstRound
          ? "after its first training pass, before any averaging"
          : "before federation"}
        . Attack bars show recall.
      </p>
      <div className="stageKey">
        {stages.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
      <div className="stagePlots">
        {["Overall accuracy", ...labels.slice(1)].map((name, i) => {
          const values = stages.map((s) =>
            i ? stats(s.score, i).recall : s.score.accuracy,
          );
          return (
            <div
              className="stagePlot"
              key={name}
              role="img"
              aria-label={
                name +
                " · " +
                stages.map((s, k) => s.name + " " + pct(values[k])).join(", ")
              }
            >
              <div className="stageBars">
                {stages.map((s, k) => (
                  <div key={s.name}>
                    <div
                      style={{ height: pct(values[k]), background: s.color }}
                    >
                      <b style={{ color: s.color }}>{pct(values[k])}</b>
                    </div>
                  </div>
                ))}
              </div>
              <h4>{name}</h4>
            </div>
          );
        })}
      </div>
      <div className="studyLine">
        <h3>Detection and false alarms</h3>
        <select
          aria-label="Inspect detection rates"
          value={topic}
          onChange={(e) => setTopic(Number(e.target.value))}
        >
          {labels.slice(1).map((name, i) => (
            <option key={name} value={i + 1}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <div className="scroll">
        <table className="attackDetails">
          <thead>
            <tr>
              <th>Model</th>
              <th>Detected</th>
              <th>Recall</th>
              <th>Precision</th>
              <th>F1</th>
              <th>Normal → {labels[topic]}</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((s) => {
              const r = stats(s.score, topic);
              return (
                <tr key={s.name}>
                  <td style={{ color: s.color }}>{s.name}</td>
                  <td data-title="Detected">
                    {number(r.hits)} / {number(r.count)}
                  </td>
                  <td data-title="Recall">{pct(r.recall)}</td>
                  <td data-title="Precision">{pct(r.precision)}</td>
                  <td data-title="F1">{pct(r.f1)}</td>
                  <td data-title={"Normal → " + labels[topic]}>
                    {number(s.score.matrix[0][topic])}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {models.withTrees && (
        <p>
          For comparison, adding the boosted trees to FedAvg without extra
          epochs gives {pct(models.withTrees.accuracy)} overall accuracy and{" "}
          {pct(stats(models.withTrees, topic).recall)} {labels[topic]} recall.
          The improved model also uses the accepted local updates.
        </p>
      )}
      <small>
        Recall is the share of real attacks caught. Precision is the share of
        alerts that were correct. F1 combines the two.
      </small>
    </section>
  );
}

function BatchList({ summary, request }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState("All labels");
  const [wrong, setWrong] = useState(false);
  const [offset, setOffset] = useState(0);
  const step = 10;
  useEffect(() => {
    let active = true;
    request("improvement/batch")
      .then((result) => {
        if (active && result.summary.id === summary.id) setRows(result.rows);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [summary.id, request]);
  const visible = rows.filter(
    (r) =>
      (filter === "All labels" || filter === r.activity) &&
      (!wrong || !r.correct),
  );
  const bf = stats(summary);
  return (
    <div className="batchOutput">
      <div className="studyLine">
        <h3>Detection results · {summary.source}</h3>
        <a href="/api/improvement/batch.csv" download>
          <Download size={16} />
          Download results
        </a>
      </div>
      <div className="batchTiles" role="status">
        <div>
          <small>Flows checked</small>
          <strong>{number(summary.count)}</strong>
          <small>{number(summary.count - summary.correct)} misclassified</small>
        </div>
        <div>
          <small>Accuracy</small>
          <strong>{pct(summary.accuracy)}</strong>
          <small>{number(summary.correct)} correct</small>
        </div>
        <div>
          <small>Brute force recall</small>
          <strong>{pct(bf.recall)}</strong>
          <small>
            {bf.count
              ? number(bf.hits) + " / " + number(bf.count) + " detected"
              : "No brute force rows"}
          </small>
        </div>
        <div>
          <small>Brute force precision</small>
          <strong>{pct(bf.precision)}</strong>
          <small>{number(summary.matrix[0][3])} normal flows flagged</small>
        </div>
      </div>
      <div className="studyLine">
        <h3>Recorded attack list</h3>
        <div className="filters">
          <select
            aria-label="Filter actual attacks"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setOffset(0);
            }}
          >
            {["All labels", ...labels].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={wrong}
              onChange={(e) => {
                setWrong(e.target.checked);
                setOffset(0);
              }}
            />{" "}
            Mistakes only
          </label>
        </div>
      </div>
      {error ? (
        <p role="alert">Unable to load the list. Run the dataset again.</p>
      ) : !rows.length ? (
        <p>Loading recorded flows…</p>
      ) : visible.length === 0 ? (
        <p>No matching records.</p>
      ) : (
        <>
          <div className="scroll">
            <table className="auditRows attackDetails">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Actual label</th>
                  <th>Prediction</th>
                  <th>Result</th>
                  <th>Confidence</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(offset, offset + step).map((row) => (
                  <tr key={row.id}>
                    <td>#{row.id}</td>
                    <td data-title="Actual label">{row.activity}</td>
                    <td data-title="Prediction">{row.prediction}</td>
                    <td
                      data-title="Result"
                      className={row.correct ? "success" : "mistake"}
                    >
                      {row.correct
                        ? row.activity === "Normal"
                          ? "Correct"
                          : "Detected"
                        : "Misclassified"}
                    </td>
                    <td data-title="Confidence">
                      {row.correct ? pct(row.confidence) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="studyLine pagesBatch">
            <small>
              {number(offset + 1)}–
              {number(Math.min(offset + step, visible.length))} of{" "}
              {number(visible.length)}
            </small>
            <div className="row">
              <button
                aria-label="Previous records"
                disabled={offset === 0}
                onClick={() => setOffset(offset - step)}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                aria-label="Next records"
                disabled={offset + step >= visible.length}
                onClick={() => setOffset(offset + step)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function Detector({ study: s, act, disabled, request }) {
  const [file, setFile] = useState(null);
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);
  const ready = s.detectorReady;
  const locked = !ready || disabled || pending;
  const r = s.latest;
  const correct = r && r.activity === r.prediction;
  const run = async () => {
    setProblem("");
    setPending(true);
    try {
      if (file && (!file.size || file.size > 4 * 1024 * 1024))
        throw Error("Choose a nonempty CSV up to 4 MiB.");
      await act("batch", file ? { csv: await file.text() } : {}, setProblem);
    } catch (e) {
      setProblem(e.message);
    } finally {
      setPending(false);
    }
  };
  return (
    <section className="studyDetect" id="study-simulator">
      <div className="studyLine">
        <h3>
          <ShieldCheck size={19} />
          Automatic attack detection
        </h3>
        <span className="modelLabel">
          {ready ? "Improved global only" : "Waiting for improvement"}
        </span>
      </div>
      {!ready && (
        <p role="status">
          {s.extraEpochs != null
            ? "No improved global model passed validation. Auto-detection is unavailable."
            : "Complete Improve Weak Hospital to enable detection."}
        </p>
      )}
      <p>
        Run a complete dataset in one click. Each row is classified from its
        traffic features before the app compares the prediction with the
        recorded label. No network traffic is sent.
      </p>
      <div className="uploadPanel">
        <FileSpreadsheet size={24} />
        <div>
          <h3>{file ? file.name : "2,400 recorded flows"}</h3>
          <small>
            {file
              ? "Selected CSV · " + number(file.size) + " bytes"
              : "600 each of DoS, port scanning, brute force and normal traffic"}
          </small>
        </div>
        <label className="batchFile">
          <Upload size={15} />
          Choose CSV
          <input
            type="file"
            aria-label="Upload test CSV"
            accept=".csv,text/csv"
            disabled={pending}
            onChange={(e) => {
              setFile(e.target.files[0] || null);
              setProblem("");
              e.target.value = "";
            }}
          />
        </label>
        {file && (
          <button
            disabled={pending}
            onClick={() => {
              setFile(null);
              setProblem("");
            }}
          >
            Use sample
          </button>
        )}
      </div>
      <div className="studyLine batchActions">
        <button className="primary" disabled={locked} onClick={run}>
          {pending ? <LoaderCircle className="spin" /> : <Play />}
          {pending ? "Classifying…" : "Run auto-detection"}
        </button>
        <a href="/api/improvement/flows.csv" download>
          <Download size={15} />
          Sample dataset
        </a>
      </div>
      {problem && (
        <p role="alert" className="mistake">
          {problem}
          {s.batch && " The list below shows the last successful run."}
        </p>
      )}
      <details>
        <summary>CSV formats and evaluation rules</summary>
        <p>
          For real recorded features, use the sample headers and a label on
          every row. Upload separate evaluation data. Rows used for training,
          validation or the final test are excluded.
        </p>
        <p>
          For an ordered demonstration, use a single column headed <b>label</b>{" "}
          with one name per line. Supported names are Normal, DoS, Port scanning
          and Brute force. Each name requests a recorded example from the
          simulation pool. Examples repeat after 600 of the same type. Only
          files with features test your own traffic.
        </p>
        <small>
          UTF-8 CSV · 4 MiB maximum · up to 30,000 rows · use de-identified
          research data only.
        </small>
      </details>
      {s.batch && (
        <BatchList key={s.batch.id} summary={s.batch} request={request} />
      )}
      <div className="manualReplay">
        <h3>Try one recorded flow</h3>
        <div className="studySimButtons">
          {[
            "Random attack",
            "DoS",
            "Port scanning",
            "Brute force",
            "Normal",
          ].map((activity, i) => (
            <button
              key={activity}
              disabled={locked}
              onClick={() => act("simulate", { activity })}
            >
              {i === 0 ? "Simulate random attack" : activity}
            </button>
          ))}
        </div>
        {r && (
          <div className="studyOutcome" role="status">
            <div>
              <small>Actual · {r.detector}</small>
              <h3>{r.activity}</h3>
            </div>
            <div>
              <small>Prediction</small>
              <h3>{r.prediction}</h3>
            </div>
            <div className={correct ? "success" : "mistake"}>
              <h3>
                {correct ? (
                  <CheckCircle size={17} />
                ) : (
                  <CircleAlert size={17} />
                )}
                {correct
                  ? r.activity === "Normal"
                    ? "Correct"
                    : "Detected"
                  : "Misclassified"}
              </h3>
              <small>
                {correct
                  ? pct(r.confidence) + " confidence"
                  : "Incorrect class"}
              </small>
            </div>
            <details>
              <summary>Inspect recorded flow</summary>
              <div className="filters">
                {Object.entries(r.features).map(([k, v]) => (
                  <small key={k}>
                    {k} · {v}
                  </small>
                ))}
              </div>
            </details>
          </div>
        )}
      </div>
    </section>
  );
}
