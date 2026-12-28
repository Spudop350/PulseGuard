import React, { useState } from "react";
import {
  Check,
  Activity,
  Hospital,
  Timer,
  Play,
  Crosshair,
  CircleAlert,
  FlaskConical,
  ArrowRight,
  Download,
  LoaderCircle,
  RotateCcw,
  ShieldCheck,
  ScanLine,
} from "lucide-react";
import Detector, { StageChart } from "./Detection";
import "./improvement.css";

const steps = [
  ["run", "Run FedAvg", "new", Play],
  ["check", "Check Hospital Performance", "trained", ScanLine],
  ["improve", "Improve Weak Hospital", "checked", Activity],
  ["compare", "Compare Before vs After", "improved", Crosshair],
];
const pct = (n) => (n == null ? "—" : (100 * n).toFixed(2) + "%");
const secs = (n) => (n == null ? "—" : n.toFixed(3) + " s");
const fmt = (n) => n.toLocaleString("en");

function Steps({ study: s, disabled, act, issue, pending }) {
  const current =
    s.stage === "compared" ? 4 : steps.findIndex((row) => row[2] === s.stage);
  const tips = [
    "Train one seven-class neural network from a common starting point. The baseline runs 30 rounds of plain FedAvg.",
    "The global network is ready. Check it separately on each hospital’s validation flows.",
    "Only hospitals at or below 90% F1 get extra neural training. Each hospital also trains a boosted tree model.",
    "Decisions are locked. Compare both approaches on the reserved test flows.",
    "Comparison complete. Running FedAvg again replaces this experiment’s results.",
  ];
  return (
    <section className="studySteps">
      <div className="studyLine">
        <h3>Weak Hospital Improvement System</h3>
        <small>
          {s.running
            ? "Round " + s.round + " / " + s.total
            : current + " of 4 steps complete"}
        </small>
      </div>
      <div className="studyButtons">
        {steps.map(([action, label, stage, Icon], i) => {
          const repeat = i === 0 && current === 4;
          const Symbol =
            (s.running && !i) || pending === action
              ? LoaderCircle
              : repeat
                ? RotateCcw
                : i < current
                  ? Check
                  : Icon;
          return (
            <button
              key={action}
              className={
                current === i
                  ? "primary"
                  : i < current && !repeat
                    ? "doneStep"
                    : ""
              }
              onClick={() => act(action)}
              disabled={disabled || !!issue || (!repeat && s.stage !== stage)}
            >
              <Symbol
                size={17}
                className={
                  (s.running && !i) || pending === action ? "spin" : ""
                }
              />
              {label}
            </button>
          );
        })}
      </div>
      {s.running && (
        <progress value={s.round} max={s.total} aria-label="FedAvg rounds" />
      )}
      <p role="status">
        {issue ||
          s.error ||
          (s.running
            ? "Each hospital is training locally. The server averages the network weights after every round."
            : pending === "improve"
              ? "Training the boosted trees and checking the extra epochs on each hospital’s validation set…"
              : tips[current])}
      </p>
    </section>
  );
}

function ValidationCard({ client, row: r, lowest }) {
  const site = client.hospital;
  return (
    <section className={"studyCard" + (lowest ? " lowScore" : "")}>
      <div className="studyLine">
        <h3>
          <Hospital size={17} />
          Hospital {site}
        </h3>
        {lowest && <span className="lowTag">Lowest F1</span>}
      </div>
      <p>
        {client.attack} · {fmt(client.n)} training flows
      </p>
      {r ? (
        <>
          <div className="studyLine">
            <div>
              <small>Initial F1</small>
              <strong>{pct(r.before.f1)}</strong>
            </div>
            {r.after && (
              <>
                <ArrowRight size={16} />
                <div>
                  <small>Retained F1</small>
                  <strong>{pct(r.after.f1)}</strong>
                </div>
              </>
            )}
          </div>
          <div className="studyMeter">
            <i style={{ width: pct((r.after || r.before).f1) }} />
          </div>
          <div className="studyLine">
            <small>Accuracy</small>
            <span>
              {pct(r.before.accuracy)}
              {r.after ? " → " + pct(r.after.accuracy) : ""}
            </span>
          </div>
          <div className="studyLine">
            <b>
              {r.epochs
                ? "+" + r.epochs + " local epochs"
                : "No extra training"}
            </b>
            {r.decision && (
              <span className={r.decision === "Kept" ? "success" : "muted"}>
                {r.decision}
              </span>
            )}
          </div>
          {r.candidate && (
            <small>
              Trial F1 {pct(r.candidate.f1)} · {secs(r.seconds)}
            </small>
          )}
        </>
      ) : (
        <>
          <div className="studyLine">
            <small>Normal</small>
            <b>{fmt(client.normal)}</b>
          </div>
          {Object.entries(client.attackCounts).map(([name, count]) => (
            <div className="studyLine" key={name}>
              <small>{name}</small>
              <b>{fmt(count)}</b>
            </div>
          ))}
          <div className="studyLine">
            <small>Validation F1</small>
            <b>Pending</b>
          </div>
        </>
      )}
    </section>
  );
}

function Delta({ before, after }) {
  const diff = 100 * (after - before);
  return (
    <b className={diff > 0 ? "success" : diff < 0 ? "mistake" : "muted"}>
      {diff > 0 ? "+" : ""}
      {diff.toFixed(2)} pp
    </b>
  );
}

function BarPair({ label, row, metric }) {
  return (
    <div className="studyBarPair">
      <div className="studyLine">
        <h3>{label}</h3>
        <Delta before={row.before[metric]} after={row.after[metric]} />
      </div>
      {["before", "after"].map((k) => (
        <div className={"studyBar " + k} key={k}>
          <small>{k === "before" ? "Before" : "After"}</small>
          <div>
            <i style={{ width: pct(row[k][metric]) }} />
          </div>
          <b>{pct(row[k][metric])}</b>
        </div>
      ))}
    </div>
  );
}

function Comparison({ study: s }) {
  const [metric, setMetric] = useState("f1");
  const c = s.comparison;
  return (
    <section className="studyResults" id="study-results">
      <div className="studyLine">
        <h3>Hospital test · Before vs after</h3>
        <a className="row" href="/api/improvement/results.csv" download>
          <Download size={15} />
          Save CSV
        </a>
      </div>
      <p>
        These scores use each hospital’s retained copy. The chart above tests
        the single improved global detector. Both checks use the same{" "}
        {fmt(c.before.count)} flows. Each hospital receives{" "}
        {fmt(c.rows[0].before.count)} distinct flows matching its normal traffic
        and attack mix.
      </p>
      <div className="studyTotals">
        <div>
          <small>Overall accuracy</small>
          <strong>
            {pct(c.before.accuracy)} → {pct(c.after.accuracy)}
          </strong>
          <Delta before={c.before.accuracy} after={c.after.accuracy} />
        </div>
        <div>
          <small>Training time</small>
          <strong>
            {secs(s.seconds)} → {secs(s.seconds + s.extraSeconds)}
          </strong>
          <small>
            Added time includes {secs(s.specialistSeconds)} for trees
          </small>
        </div>
        <div>
          <small>Total local epochs</small>
          <strong>
            {s.total * s.rows.length} →{" "}
            {s.total * s.rows.length + s.extraEpochs}
          </strong>
          <small>
            {s.extraEpochs} attempted · {s.retainedEpochs} retained
          </small>
        </div>
      </div>
      <div className="studyLine">
        <h3>Hospital test scores</h3>
        <select
          aria-label="Test chart metric"
          value={metric}
          onChange={(e) => setMetric(e.target.value)}
        >
          <option value="f1">F1 score</option>
          <option value="accuracy">Accuracy</option>
        </select>
      </div>
      <div className="studyGrid">
        {c.rows.map((r) => (
          <BarPair
            key={r.site}
            row={r}
            label={"Hospital " + r.site}
            metric={metric}
          />
        ))}
      </div>
      <small>
        Blue shows plain FedAvg. Green shows the retained hospital model.
        Changes are in percentage points (pp).
      </small>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Hospital</th>
              <th>Accuracy before</th>
              <th>Accuracy after</th>
              <th>F1 before</th>
              <th>F1 after</th>
              <th>Extra epochs</th>
            </tr>
          </thead>
          <tbody>
            {c.rows.map((r, i) => (
              <tr key={r.site}>
                <td>
                  {r.site} · {r.attack}
                </td>
                <td>{pct(r.before.accuracy)}</td>
                <td>{pct(r.after.accuracy)}</td>
                <td>{pct(r.before.f1)}</td>
                <td>{pct(r.after.f1)}</td>
                <td>{s.rows[i].epochs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="studyStress">
        <h3>What if every hospital sees all six attacks?</h3>
        <p>
          On the full seven-class test set, average accuracy across hospitals
          went from {pct(c.before.accuracy)} to {pct(c.allTraffic)}. This second
          check shows whether specializing makes other traffic harder to
          recognize.
        </p>
        <div className="filters">
          {c.rows.map((r) => (
            <span key={r.site}>
              Hospital {r.site} · {pct(r.allTraffic)}{" "}
              <Delta before={c.before.accuracy} after={r.allTraffic} />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Improvement({ data, busy, run, request, go }) {
  const { study: s, setup, training } = data;
  const disabled = busy || s.running;
  const issue =
    setup.issue ||
    (setup.running || training.running
      ? "Another training run is active. Wait for it to finish."
      : null);
  const [pending, setPending] = useState(null);
  const act = async (action, body = {}, onError) => {
    setPending(action);
    await run(async () => {
      try {
        await request("improvement/" + action, body);
      } catch (error) {
        if (onError) onError(error.message);
        else throw error;
      }
    });
    setPending(null);
    if (action === "compare") {
      requestAnimationFrame(() =>
        document
          .getElementById("model-stages")
          ?.scrollIntoView({ block: "start" }),
      );
    }
  };
  return (
    <div className="study">
      <div className="metrics four">
        {[
          [Hospital, "Connected hospitals", setup.clients.length],
          [CircleAlert, "Weak hospitals identified", s.weak ?? "—"],
          [
            ShieldCheck,
            "Lowest initial F1",
            s.weakest ? "Hospital " + s.weakest.join(", ") : "—",
          ],
          [Timer, "Extra epochs", s.extraEpochs ?? "—"],
        ].map(([Icon, label, value]) => (
          <section key={label}>
            <div className="row">
              <Icon size={16} />
              {label}
            </div>
            <strong>{value}</strong>
          </section>
        ))}
      </div>
      <Steps
        study={s}
        disabled={disabled}
        act={act}
        issue={issue}
        pending={pending}
      />
      <div className="studyLine">
        <h3>Hospital validation</h3>
        <div className="filters">
          <button onClick={() => go(7)}>
            View datasets <ArrowRight size={15} />
          </button>
          <button
            disabled={disabled || !s.detectorReady}
            onClick={() =>
              document
                .getElementById("study-simulator")
                ?.scrollIntoView({ block: "start" })
            }
          >
            <FlaskConical size={15} /> Open simulator
          </button>
        </div>
      </div>
      <div className="studyGrid">
        {setup.clients.map((c, i) => (
          <ValidationCard
            key={c.hospital}
            client={c}
            row={s.rows[i]}
            lowest={s.weakest?.includes(c.hospital)}
          />
        ))}
      </div>
      <div className="studyRule">
        <span>Above 90% F1 · No extra training</span>
        <span>80% to 90% · 2 epochs</span>
        <span>Below 80% · 4 epochs</span>
      </div>
      <small>
        Each site has 2,100 validation flows. F1 balances precision and recall.
        We average F1 for normal traffic and both local attacks equally.
        Extra training updates a local copy only. Keep it if F1 rises on the
        same validation set. Otherwise restore the global model.
      </small>
      {s.comparison && (
        <>
          <div id="model-stages">
            <StageChart
              models={s.comparison.shared}
              specialties={Object.fromEntries(
                s.rows.map((r) => [r.site, r.attack]),
              )}
              firstRound
            />
          </div>
          <Comparison study={s} />
        </>
      )}
      <Detector
        key={s.stage === "new" ? "setup" : "active"}
        study={s}
        request={request}
        act={act}
        disabled={disabled}
      />
      <details className="studyNotes">
        <summary>How this experiment stays separate</summary>
        <p>
          The four buttons use the datasets selected on Hospital Training.
          Changing those files clears this experiment. The main labs, shared
          detector, saved weights and lab history stay independent.
        </p>
        <p>
          Each extra epoch applies 20% of its weight change. Candidate models
          combine the local update with three boosted tree models. Each hospital
          checks a small set of weights for its two attacks using validation F1.
          A tie or decline restores the plain global network. The server
          averages the retained neural weights and adds the boosted trees. Only
          a gain in mean validation F1 enables auto-detection. Training time
          includes tree fitting and extra epochs.
        </p>
        <p>
          The simulator uses recorded research flows from a separate pool. The
          hospitals are simulated, and the dataset comes from a 5G testbed.
        </p>
      </details>
    </div>
  );
}
