import React, { useRef } from "react";
import {
  Hospital,
  Upload,
  Download,
  CircleCheck,
  BrainCircuit,
  ArrowRight,
  Play,
  FlaskConical,
  FileSpreadsheet,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";

const format = (value) => value.toLocaleString("en");
import { samples, labels } from "./labels";
const tones = ["#62afff", "#ac93ff", "#ffb661"];

// The pulses illustrate learning. Progress and scores come from completed epochs.
function Neurons({ running, ready }) {
  const layers = [
    [26, 55, 84],
    [14, 41, 69, 96],
    [22, 55, 88],
    [36, 74],
  ];
  const x = [20, 100, 180, 260];
  return (
    <svg
      className={"netArt " + (running ? "learning" : ready ? "learned" : "")}
      viewBox="0 0 280 110"
      aria-hidden="true"
    >
      {layers.slice(0, -1).map((layer, i) =>
        layer.map((y, j) =>
          layers[i + 1].map((end, k) => {
            const path =
              "M" +
              x[i] +
              " " +
              y +
              " C" +
              (x[i] + 38) +
              " " +
              y +
              " " +
              (x[i] + 42) +
              " " +
              end +
              " " +
              x[i + 1] +
              " " +
              end;
            return (
              <g key={i + "-" + j + "-" + k}>
                <path d={path} />
                {running && (
                  <path
                    d={path}
                    className="pulsePath"
                    pathLength="100"
                    style={{
                      animationDelay: i * 0.3 + (j * 2 + k) * 0.16 + "s",
                    }}
                  />
                )}
              </g>
            );
          }),
        ),
      )}
      {layers.map((layer, i) =>
        layer.map((y, j) => (
          <g
            key={i + "-" + j}
            style={{ animationDelay: i * 0.3 + j * 0.12 + "s" }}
            className="neuron"
          >
            <circle cx={x[i]} cy={y} r="8" fill="currentColor" opacity=".18" />
            <circle cx={x[i]} cy={y} r="3.6" fill="currentColor" />
          </g>
        )),
      )}
    </svg>
  );
}

function Client({ client: c, index, setup, run, busy, request }) {
  const input = useRef(null);
  const locked = busy || setup.ready || setup.running;
  const score = setup.scores[index];
  const setData = (source, file) =>
    run(async () => {
      if (
        file &&
        (file.size > 4194304 || !file.name.toLowerCase().endsWith(".csv"))
      )
        throw Error("Select a CSV up to 4 MiB.");
      await request("dataset", {
        site: c.hospital,
        source,
        filename: file?.name,
        csv: file ? await file.text() : undefined,
      });
    });
  return (
    <section className="clientCard" style={{ "--tone": tones[index] }}>
      <div className="between">
        <div className="row">
          <span className="tile">
            <Hospital size={20} />
          </span>
          <h3>Hospital {c.hospital}</h3>
        </div>
        <span className="clientTag">2 attacks</span>
      </div>
      <div className="networkBox">
        <Neurons running={setup.running} ready={setup.ready} />
      </div>
      <div className="between localStatus">
        <b>
          {setup.ready
            ? "Trained"
            : setup.running
              ? "Training locally"
              : "Dataset ready"}
        </b>
        {setup.ready ? (
          <CircleCheck size={17} />
        ) : setup.running ? (
          <span>
            Epoch {setup.epoch} / {setup.total}
          </span>
        ) : (
          <span>{format(c.n)} rows</span>
        )}
      </div>
      {(setup.ready || setup.running) && (
        <>
          <div className="epochTrack">
            <div style={{ width: (100 * setup.epoch) / setup.total + "%" }} />
          </div>
          <div className="between localScore">
            <small>Local validation accuracy</small>
            <b>{score === null ? "—" : (score * 100).toFixed(2) + "%"}</b>
          </div>
        </>
      )}
      <label className="sourceLabel">
        Training data
        <select
          aria-label={"Dataset for Hospital " + c.hospital}
          disabled={locked}
          value={c.source}
          onChange={(e) => setData(e.target.value)}
        >
          {Object.entries(samples).map(([k, v]) => (
            <option key={k} value={k}>
              {v.join(" + ")}
            </option>
          ))}
          {c.source === "upload" && (
            <option value="upload">Uploaded CSV</option>
          )}
        </select>
      </label>
      <div className="fileName" title={c.filename}>
        <FileSpreadsheet size={15} />
        <span>{c.filename}</span>
      </div>
      <div className="dist">
        {[c.normal, ...Object.values(c.attackCounts)].map((n, i) => (
          <span key={i} style={{ width: (100 * n) / c.n + "%" }} />
        ))}
      </div>
      <div className="counts">
        {Object.entries({ Normal: c.normal, ...c.attackCounts }).map(([label, n]) => (
          <span key={label}>{label} <b>{format(n)}</b></span>
        ))}
      </div>
      <div className="cardActions">
        <input
          type="file"
          hidden
          ref={input}
          accept=".csv,text/csv"
          aria-label={"Upload Hospital " + c.hospital}
          onChange={(e) => {
            const file = e.target.files[0];
            e.target.value = "";
            if (file && !locked) setData("upload", file);
          }}
        />
        <button disabled={locked} onClick={() => input.current.click()}>
          <Upload size={15} />
          Upload CSV
        </button>
        <a
          download
          href={
            "/api/sample/" + (c.source === "upload" ? c.hospital : c.source)
          }
          aria-label={"Download sample for Hospital " + c.hospital}
        >
          <Download size={15} />
          Sample CSV
        </a>
      </div>
    </section>
  );
}

export default function HospitalSetup({
  data,
  run,
  busy,
  go,
  request,
  select,
}) {
  const setup = data.setup;
  const state = setup.ready ? (data.metrics.shared ? 3 : 2) : 1;
  const total = setup.clients.reduce((a, c) => a + c.n, 0);
  return (
    <>
      <div className="setupSteps">
        {["Local training", "Attack simulation", "Federated learning"].map(
          (step, i) => (
            <React.Fragment key={step}>
              <button
                aria-current={state === i + 1 ? "step" : undefined}
                disabled={!setup.ready && i > 0}
                onClick={() => go([7, 1, 3][i])}
              >
                {i < state - 1 ? <CircleCheck size={17} /> : <b>0{i + 1}</b>}
                {step}
              </button>
              {i < 2 && <ArrowRight size={15} />}
            </React.Fragment>
          ),
        )}
      </div>
      <div className={setup.running ? "clients fitting" : "clients"}>
        {setup.clients.map((c, i) => (
          <Client
            key={c.hospital}
            client={c}
            index={i}
            setup={setup}
            run={run}
            busy={busy}
            request={request}
          />
        ))}
      </div>
      {(setup.error || setup.issue) && (
        <div role="alert" className="error setupAlert">
          {setup.error || setup.issue}
        </div>
      )}
      <section className="trainPanel">
        <div className="row">
          <BrainCircuit size={30} />
          <div aria-live="polite">
            <h3>
              {setup.ready
                ? "Three local models trained"
                : setup.running
                  ? "Training three independent models"
                  : "Ready for local training"}
            </h3>
            <small>
              {setup.ready
                ? "Each model learned only its own training data."
                : format(total) +
                  " training rows · " +
                  setup.total +
                  " epochs per hospital · No weight sharing"}
            </small>
          </div>
        </div>
        {setup.ready ? (
          <div className="row">
            <button
              disabled={data.training.running}
              onClick={() => select("reset")}
            >
              Change datasets
            </button>
            <button className="primary" onClick={() => go(1)}>
              <FlaskConical />
              Open Attack Simulation Lab
            </button>
          </div>
        ) : (
          <button
            className="primary"
            disabled={busy || setup.running || !!setup.issue}
            onClick={() => run(() => request("local/train", {}))}
          >
            {setup.running ? (
              <>
                <LoaderCircle className="spin" />
                Training · {Math.floor((setup.epoch / setup.total) * 100)}%
              </>
            ) : (
              <>
                <Play />
                Train all hospitals
              </>
            )}
          </button>
        )}
      </section>
      <section className="trainPanel">
        <div className="row">
          <ShieldCheck size={27} />
          <div>
            <h3>Hospital Improvement</h3>
            <small>
              Run a separate FedAvg experiment using these datasets. Compare
              validation F1 and test results.
            </small>
          </div>
        </div>
        <button onClick={() => go(8)}>
          Open Hospital Improvement <ArrowRight size={16} />
        </button>
      </section>
      <details className="csvGuide">
        <summary>How to prepare your CSV</summary>
        <p>
          Use the three preselected samples or upload one CSV per hospital.
          Download a sample for the column format. Keep the header, with one
          network flow per row and no patient information, addresses or extra
          columns.
        </p>
        <code>
          duration,src_bytes,dst_bytes,src_pkts,dst_pkts,src_ip_bytes,dst_ip_bytes,dst_port,proto,conn_state,src_port,label
        </code>
        <p>
          Use seconds for duration, whole counts for packets and bytes, and a
          port from 0 to 65535. Protocols are tcp, udp or icmp. Connection
          states are S0, S1, SF, REJ, S2, S3, RSTO, RSTR, RSTOS0, RSTRH, SH, SHR
          or OTH.
        </p>
        <p>
          Use Normal and two attack labels per file. Choose from {labels.slice(1).join(", ")}.
          Include at least two distinct examples per label. Assign each attack to
          exactly one hospital. Each UTF-8 CSV can have up to
          30,000 rows and 4 MiB. Exact duplicates are removed. Keep evaluation
          rows out of the training set.
        </p>
      </details>
      <div className="row privacy">
        <ShieldCheck size={16} />
        This simulation processes CSVs in memory on the local Flask server. Use
        de-identified research data only.
      </div>
    </>
  );
}
