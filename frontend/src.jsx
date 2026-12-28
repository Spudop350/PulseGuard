import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  AreaChart,
  Area,
  CartesianGrid,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  LayoutDashboard,
  FlaskConical,
  Radio,
  Network,
  Hospital,
  ChartNoAxesCombined,
  ShieldCheck,
  RotateCcw,
  Play,
  ArrowRight,
  ScanLine,
  KeyRound,
  Waves,
  Shuffle,
  Server,
  Menu,
  ChevronRight,
  X,
  ShieldAlert,
  CheckCheck,
  Database,
  BrainCircuit,
  Target,
  LoaderCircle,
  ArrowUpRight,
  Building2,
  RefreshCw,
} from "lucide-react";
import HospitalSetup from "./HospitalSetup";
import Improvement from "./Improvement";
import { StageChart } from "./Detection";
import "./style.css";
import "./setup.css";

import { labels as names } from "./labels";
const sites = ["A", "B", "C"];
const pages = [
  "Overview Dashboard",
  "Attack Simulation Lab",
  "Live Threat Detection",
  "Federated Learning",
  "Hospital Network",
  "Model Performance",
  "Federated Attack Lab",
  "Hospital Training",
  "Hospital Improvement",
];
const icons = [
  LayoutDashboard,
  FlaskConical,
  Radio,
  Network,
  Hospital,
  ChartNoAxesCombined,
  BrainCircuit,
  Database,
  Activity,
];
const colors = ["#36dbb0", "#ff707d", "#a38aff", "#ffb661", "#64beff", "#ef9ad9", "#e1ce64"],
  blue = "#5faaff";
const percentFormat = new Intl.NumberFormat("en", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});
const pct = (x) => (x == null ? "—" : percentFormat.format(x));
const clock = (t) => new Date(t).toLocaleTimeString("en-GB");
const count = (list, key, val) => list.filter((e) => e[key] === val).length;
const bad = (e) => e.prediction !== "Normal";
const status = (e) => (bad(e) ? "Suspicious" : "Normal");
const sourceName = (e) =>
  e.version ? "Global v" + e.version : "Local " + e.hospital;
const stageName = (m) =>
  m.version ? "Global model v" + m.version : "Local models";
const mismatch = (e) => e.activity !== "Custom" && e.activity !== e.prediction;
const verdict = (e) =>
  mismatch(e)
    ? "Misclassified"
    : e.activity === "Custom"
      ? bad(e)
        ? "Flagged"
        : "Clear"
      : bad(e)
        ? "Detected"
        : "Correct";
const scoreText = (p, truth) =>
  truth !== "Custom" && p.prediction !== truth
    ? "Misclassified"
    : pct(p.confidence);
const replay = (e) =>
  request("predict", {
    hospital: e.hospital,
    activity: e.activity,
    features: e.features,
  });
function Dot({ red = false }) {
  return <i className={red ? "dot red" : "dot"} />;
}
function Choice({ value, set, items, label }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      {items.map((x) => (
        <option key={x}>{x}</option>
      ))}
    </select>
  );
}
function Panel({ title, extra, children, cls = "" }) {
  return (
    <section className={"panel " + cls}>
      <div className="between">
        <h3>{title}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
}
function Plot({ children, h = 210 }) {
  return (
    <div style={{ height: h, minWidth: 0 }}>
      <ResponsiveContainer>{children}</ResponsiveContainer>
    </div>
  );
}
const grid = (
  <CartesianGrid vertical={false} stroke="#273246" strokeDasharray="3 5" />
);
const tip = (
  <Tooltip
    contentStyle={{
      background: "#111b2c",
      border: "1px solid #34425b",
      borderRadius: 10,
    }}
    itemStyle={{ color: "#e8ecf3" }}
    cursor={{ fill: "#29365050" }}
  />
);
const axis = {
  stroke: "#8393ab",
  fontSize: 11,
  tickLine: false,
  axisLine: false,
};
function Key({ c, children }) {
  return (
    <span className="key">
      <b style={{ background: c }} />
      {children}
    </span>
  );
}

function Overview({ data, go, select }) {
  const { events, metrics, stats } = data;
  const [range, setRange] = useState("Last 30 min");
  const n = parseInt(range.split(" ")[1]);
  const size = (n * 60000) / 30;
  const end = Math.floor(Date.now() / size) * size;
  const series = Array.from({ length: 30 }, (_, i) => {
    const t = end - (29 - i) * size,
      group = events.filter((e) => e.time >= t && e.time < t + size);
    return {
      time: clock(t).slice(0, n < 30 ? 8 : 5),
      Activities: group.length,
      Flags: group.filter(bad).length,
    };
  });
  const types = names.map((name, i) => ({
    name,
    Detections: count(events, "prediction", name),
    fill: colors[i],
  }));
  const split = [
    { name: "Normal", value: stats.normal },
    { name: "Suspicious", value: stats.suspicious },
  ];
  const perSite = sites.map((h) => ({
    name: "Hospital " + h,
    Flags: events.filter((e) => e.hospital === h && bad(e)).length,
  }));
  return (
    <>
      <div className="metrics">
        {[
          [
            Activity,
            "Network activities",
            stats.total,
            "Monitored records",
            blue,
          ],
          [
            ShieldCheck,
            "Normal activities",
            stats.normal,
            "Classified as normal",
            colors[0],
          ],
          [
            ShieldAlert,
            "Suspicious activities",
            stats.suspicious,
            stats.attacks + " correctly identified",
            colors[1],
          ],
          [
            Target,
            "Detection accuracy",
            pct(
              metrics.shared?.accuracy ??
                sites.reduce((sum, h) => sum + metrics.local[h].accuracy, 0) /
                  sites.length,
            ),
            metrics.shared ? "Global · test set" : "Mean of 3 local models",
            colors[2],
          ],
          [
            Building2,
            "Hospitals connected",
            stats.hospitals + " / 3",
            "Simulated clients",
            "#40d0e9",
          ],
        ].map(([Icon, k, v, s, c]) => (
          <section key={k}>
            <div className="row">
              <span className="tile" style={{ color: c, background: c + "16" }}>
                <Icon size={19} />
              </span>
              {k}
            </div>
            <strong>{v}</strong>
            <small>{s}</small>
          </section>
        ))}
      </div>
      <div className="pair">
        <Panel
          title="Network traffic"
          extra={
            <Choice
              label="Time window"
              value={range}
              set={setRange}
              items={["Last 10 min", "Last 30 min", "Last 60 min"]}
            />
          }
        >
          <div className="keys">
            <Key c={blue}>Incoming activity</Key>
            <Key c={colors[1]}>Flagged flows</Key>
          </div>
          <Plot h={222}>
            <AreaChart
              data={series}
              margin={{ top: 10, right: 12, bottom: 0, left: -25 }}
            >
              <defs>
                <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor={blue} stopOpacity=".38" />
                  <stop offset="100%" stopColor={blue} stopOpacity="0" />
                </linearGradient>
              </defs>
              {grid}
              <XAxis {...axis} dataKey="time" minTickGap={25} dy={8} />
              <YAxis {...axis} allowDecimals={false} />
              {tip}
              <Area
                type="monotone"
                dataKey="Activities"
                stroke={blue}
                strokeWidth={2.5}
                fill="url(#sky)"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="Flags"
                stroke={colors[1]}
                strokeWidth={2.2}
                fill="#ff707d15"
                isAnimationActive={false}
              />
            </AreaChart>
          </Plot>
        </Panel>
        <Panel
          title="Activity breakdown"
          extra={<span className="muted">All events</span>}
        >
          <div className="donut">
            <Plot h={198}>
              <PieChart>
                <Pie
                  data={stats.total ? split : [{ name: "Empty", value: 1 }]}
                  dataKey="value"
                  innerRadius={66}
                  outerRadius={83}
                  startAngle={90}
                  endAngle={-270}
                  paddingAngle={stats.normal && stats.suspicious ? 3 : 0}
                  stroke="none"
                  cornerRadius={4}
                  isAnimationActive={false}
                >
                  {split.map((x, i) => (
                    <Cell key={i} fill={stats.total ? colors[i] : "#28344b"} />
                  ))}
                </Pie>
                {stats.total > 0 && tip}
              </PieChart>
            </Plot>
            <div>
              <strong>{stats.total}</strong>
              <small>Total activities</small>
            </div>
          </div>
          {split.map((x, i) => (
            <div className="between legend" key={i}>
              <Key c={colors[i]}>{x.name}</Key>
              <span>
                {x.value} &nbsp;{" "}
                <small>{pct(stats.total ? x.value / stats.total : 0)}</small>
              </span>
            </div>
          ))}
        </Panel>
      </div>
      <div className="equal">
        {["Predicted attack categories", "Flags by hospital"].map(
          (title, i) => (
            <Panel key={title} title={title}>
              <Plot h={215}>
                <BarChart
                  layout="vertical"
                  data={i ? perSite : types.slice(1)}
                  margin={{ top: 12, right: 30, left: 0, bottom: 0 }}
                >
                  <XAxis
                    type="number"
                    hide
                    domain={[0, (v) => Math.max(v, 1)]}
                  />
                  <YAxis
                    {...axis}
                    tick={{ fill: "#b4c1d5", fontSize: 12 }}
                    type="category"
                    width={118}
                    dataKey="name"
                  />
                  {tip}
                  <Bar
                    dataKey={i ? "Flags" : "Detections"}
                    fill={blue}
                    barSize={13}
                    background={{ fill: "#1d2a40", radius: 6 }}
                    radius={6}
                    label={{ position: "right", fill: "#fff", fontSize: 12 }}
                    isAnimationActive={false}
                  />
                </BarChart>
              </Plot>
            </Panel>
          ),
        )}
      </div>
      <History events={events} go={go} select={select} />
    </>
  );
}

function History({ events, go, select }) {
  const [site, S] = useState("All hospitals"),
    [cat, C] = useState("All categories"),
    [result, R] = useState("All results");
  const [limit, L] = useState(30);
  const filtered = events.filter(
    (e) =>
      (site.startsWith("All") || site === "Hospital " + e.hospital) &&
      (cat.startsWith("All") || cat === e.prediction) &&
      (result.startsWith("All") || result === status(e)),
  );
  return (
    <Panel
      title={go ? "Recent detections" : "Detection history"}
      extra={
        go ? (
          <button className="text" onClick={() => go(2)}>
            View all <ArrowRight size={15} />
          </button>
        ) : (
          <small>{filtered.length} records</small>
        )
      }
    >
      {!go && (
        <div className="filters">
          <Choice
            label="Hospital"
            value={site}
            set={S}
            items={["All hospitals", ...sites.map((h) => "Hospital " + h)]}
          />
          <Choice
            label="Category"
            value={cat}
            set={C}
            items={["All categories", ...names]}
          />
          <Choice
            label="Result"
            value={result}
            set={R}
            items={["All results", "Normal", "Suspicious"]}
          />
        </div>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Timestamp",
                "Hospital",
                "Scenario",
                "Model",
                "Predicted result",
                "Attack category",
                "Confidence",
                "Status",
                "",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, go ? 5 : limit).map((e) => (
              <tr key={e.id} onClick={() => select(e)}>
                <td>{clock(e.time)}</td>
                <td>Hospital {e.hospital}</td>
                <td>{e.activity}</td>
                <td className="source">{sourceName(e)}</td>
                <td>
                  <span className={"badge " + (bad(e) ? "warn" : "")}>
                    {status(e)}
                  </span>
                </td>
                <td>{bad(e) ? e.prediction : "—"}</td>
                <td>{mismatch(e) ? "—" : pct(e.confidence)}</td>
                <td
                  className={
                    e.activity !== "Custom" && e.prediction !== e.activity
                      ? "mistake"
                      : ""
                  }
                >
                  {verdict(e)}
                </td>
                <td>
                  <button className="text" aria-label="Inspect record">
                    <ArrowUpRight size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && (
        <p>No matching activities. Run a simulation to add a record.</p>
      )}
      {!go && filtered.length > limit && (
        <button onClick={() => L(limit + 30)}>Show more</button>
      )}
    </Panel>
  );
}

function Detail({ event: e }) {
  return (
    <>
      <div className="between">
        <h2
          style={{
            color: mismatch(e)
              ? "#ffb661"
              : colors[names.indexOf(e.prediction)],
          }}
        >
          {mismatch(e) ? "Misclassified" : e.prediction}
        </h2>
        {!mismatch(e) && <b>{pct(e.confidence)} confidence</b>}
      </div>
      <p>
        Hospital {e.hospital} · {new Date(e.time).toLocaleString()} ·{" "}
        {sourceName(e)}
      </p>
      <div className="resultBox">
        <div className="between">
          <small>Scenario</small>
          <b>{e.activity}</b>
        </div>
        <div className="between">
          <small>{mismatch(e) ? "Model predicted" : "Outcome"}</small>
          <b className={e.prediction === e.activity ? "success" : "mistake"}>
            {mismatch(e) ? e.prediction : verdict(e)}
          </b>
        </div>
        {e.before && (
          <>
            <div className="rule">Same flow · before and after</div>
            <div className="between">
              <small>Local {e.hospital}</small>
              {e.before.prediction} · {scoreText(e.before, e.activity)}
            </div>
            <div className="between">
              <small>Global v{e.version}</small>
              {e.prediction} · {scoreText(e, e.activity)}
            </div>
          </>
        )}
        {!e.version &&
          e.activity !== "Normal" &&
          !e.specialty.split(" + ").includes(e.activity) &&
          e.activity !== "Custom" && (
            <small>
              Hospital {e.hospital} learned normal traffic and {e.specialty}{" "}
              only. This scenario is outside its training labels.
            </small>
          )}
      </div>
      {Object.entries(e.features).map(([k, v]) => (
        <div className="between legend" key={k}>
          <small>{k.replaceAll("_", " ")}</small>
          {v}
        </div>
      ))}
    </>
  );
}
function SimulationMode({ varied, setVaried }) {
  return (
    <div className="simMode">
      <div className="datasetSwitch">
        <button aria-pressed={!varied} onClick={() => setVaried(false)}>
          Fixed examples
        </button>
        <button aria-pressed={varied} onClick={() => setVaried(true)}>
          Varied examples
        </button>
      </div>
      <small>
        {varied
          ? "Each scenario samples a new variant from the lab pool."
          : "Each scenario replays the same example across all hospitals. Random activity always varies."}
      </small>
    </div>
  );
}
function Scenarios({ simulate, busy, topic }) {
  return (
    <div className="scenarios">
      {[Activity, Waves, ScanLine, KeyRound, Network, Target, Server, Shuffle].map((Icon, i) => (
        <button
          key={i}
          disabled={busy}
          className={topic && topic === names[i] ? "selectedScenario" : ""}
          onClick={() => simulate(names[i] || "Random")}
        >
          <Icon color={colors[i] || blue} />
          Simulate{" "}
          {
            [
              "Normal Traffic",
              "DoS Attack",
              "Port Scanning",
              "Brute Force Attack",
              "DDoS Attack",
              "OS Fingerprinting",
              "HTTP Flood",
              "Random Network Activity",
            ][i]
          }
          <ChevronRight size={16} />
        </button>
      ))}
    </div>
  );
}

function Lab({ events, run, busy, go, select, data, site, setSite }) {
  const h = site.at(-1);
  const { metrics, training } = data;
  const event = events.find((e) => !e.sample && e.hospital === h);
  const original = events.find(
    (e) => !e.sample && !e.version && e.hospital === h,
  );
  const [varied, setVaried] = useState(false);
  const simulate = (activity) =>
    run(async () => {
      const record = await request("generate", { activity, varied });
      await request("predict", { ...record, hospital: h });
    });
  return (
    <>
      <div className="pair">
        <Panel
          title="Choose a scenario"
          extra={
            <Choice
              label="Target hospital"
              value={site}
              set={setSite}
              items={sites.map((h) => "Hospital " + h)}
            />
          }
        >
          <div className="resultBox modelNote">
            <div className="row">
              <BrainCircuit size={18} />
              <b>
                {metrics.shared ? stageName(metrics) : "Local model · " + site}
              </b>
            </div>
            <span>
              {metrics.shared
                ? "All hospitals use the same model. Each result also shows the original local prediction."
                : "Trained only on normal traffic and " +
                  metrics.specialties[h] +
                  ". Other attacks may be missed or misclassified."}
            </span>
            {metrics.shared ? (
              <button className="text" onClick={() => go(6)}>
                Open Federated Attack Lab <ArrowRight size={15} />
              </button>
            ) : (
              <button className="text" onClick={() => go(3)}>
                {training.running
                  ? "View training progress"
                  : "Go to federated learning"}{" "}
                <ArrowRight size={15} />
              </button>
            )}
          </div>
          {metrics.shared && original && (
            <button
              className="retest"
              disabled={busy}
              onClick={() => run(() => replay(original))}
            >
              <RefreshCw size={16} />
              Retest last local flow · {original.activity}
            </button>
          )}
          <SimulationMode varied={varied} setVaried={setVaried} />
          <Scenarios simulate={simulate} busy={busy} />
          <p>
            DoS examples use repeated one-way traffic. Brute force examples use
            FTP or SSH ports. Random activity draws from the full simulation
            pool.
          </p>
        </Panel>
        <Panel
          title={
            event && event.version !== metrics.version
              ? "Previous prediction"
              : "Model prediction"
          }
        >
          {event ? (
            <Detail event={event} />
          ) : (
            <div className="empty">
              <ScanLine size={42} />
              <p>
                {busy
                  ? "Classifying…"
                  : "Select a scenario to inspect its prediction."}
              </p>
            </div>
          )}
        </Panel>
      </div>
      <History events={events} go={go} select={select} />
    </>
  );
}

function DetectionBars({ metrics, site, topic, setTopic, rows }) {
  const [live, setLive] = useState(false);
  const index = names.indexOf(topic);
  const local = metrics.local[site.at(-1)].matrix[index];
  const shared = metrics.shared.matrix[index];
  const total = live ? rows.length : local.reduce((a, b) => a + b, 0);
  const correct = live
    ? [
        rows.filter((e) => e.before.prediction === topic).length,
        count(rows, "prediction", topic),
      ]
    : [local[index], shared[index]];
  const series = correct.map((hits, i) => ({
    name: i ? "Federated" : site + " · local",
    hits,
    rate: total ? hits / total : 0,
  }));
  const delta = total ? ((correct[1] - correct[0]) * 100) / total : 0;
  const formatCount = (n) => n.toLocaleString("en");
  return (
    <Panel
      cls="attackChart"
      title="Detection rate"
      extra={
        <Choice
          label="Compare attack"
          value={topic}
          set={setTopic}
          items={names}
        />
      }
    >
      <div className="datasetSwitch" role="group" aria-label="Evaluation data">
        <button aria-pressed={!live} onClick={() => setLive(false)}>
          Test set
        </button>
        <button aria-pressed={live} onClick={() => setLive(true)}>
          Lab runs ({rows.length})
        </button>
      </div>
      {total > 0 ? (
        <>
          <div className="delta">
            <strong
              className={
                delta > 0 ? "success" : delta < 0 ? "mistake" : "muted"
              }
            >
              {delta > 0 ? "+" : ""}
              {delta.toFixed(2)} pp
            </strong>
            <span>
              {delta === 0 ? "No change" : delta > 0 ? "Increase" : "Decrease"}{" "}
              in percentage points
              <br />
              compared with {site}
            </span>
          </div>
          <div
            role="img"
            aria-label={series
              .map((d) => d.name + " " + pct(d.rate))
              .join(", ")}
          >
            <Plot h={222}>
              <BarChart
                data={series}
                margin={{ top: 26, right: 6, bottom: 0, left: -12 }}
              >
                {grid}
                <XAxis
                  {...axis}
                  dataKey="name"
                  tick={{ fill: "#cbdaf1", fontSize: 12 }}
                  interval={0}
                  dy={7}
                />
                <YAxis
                  {...axis}
                  domain={[0, 1]}
                  ticks={[0, 0.25, 0.5, 0.75, 1]}
                  tickFormatter={(v) => Math.round(v * 100) + "%"}
                />
                <Tooltip
                  cursor={{ fill: "#29365050" }}
                  contentStyle={{
                    background: "#111b2c",
                    border: "1px solid #34425b",
                    borderRadius: 10,
                  }}
                  itemStyle={{ color: "#e8ecf3" }}
                  formatter={(v, k, item) => [
                    pct(v),
                    formatCount(item.payload.hits) + " correct",
                  ]}
                />
                <Bar
                  dataKey="rate"
                  radius={[8, 8, 0, 0]}
                  maxBarSize={90}
                  animationDuration={400}
                  label={{
                    position: "top",
                    formatter: pct,
                    fill: "#f1f6ff",
                    fontSize: 14,
                    fontWeight: 600,
                  }}
                >
                  <Cell fill={blue} />
                  <Cell fill={colors[0]} />
                </Bar>
              </BarChart>
            </Plot>
          </div>
          <div className="matchCounts">
            {series.map((d, i) => (
              <Key key={d.name} c={i ? colors[0] : blue}>
                {formatCount(d.hits)} / {formatCount(total)} correct
              </Key>
            ))}
          </div>
          <p>
            Both models classified the same {formatCount(total)}{" "}
            {topic.toLowerCase()} {total === 1 ? "flow" : "flows"}. The bars
            show the share correctly identified (recall).
          </p>
          <small>
            {live
              ? "Includes manual runs and replays from both labs for this hospital and global version. Small samples can be misleading."
              : "Held-out test records stay fixed. Switch to Lab runs to track your simulations."}
          </small>
        </>
      ) : (
        <div className="empty">
          <ChartNoAxesCombined size={40} />
          <p>
            No {topic.toLowerCase()} runs for {site} with this version yet.
            Simulate a matching flow or view the test set.
          </p>
        </div>
      )}
    </Panel>
  );
}

function FederatedLab({ events, run, busy, go, select, data, site, setSite }) {
  const { metrics, training } = data;
  const h = site.at(-1);
  const [varied, setVaried] = useState(false);
  const recent = events.filter(
    (e) =>
      !e.sample &&
      e.hospital === h &&
      e.version === metrics.version &&
      e.before &&
      names.includes(e.activity),
  );
  const original = events.find(
    (e) =>
      !e.sample && !e.version && e.hospital === h && names.includes(e.activity),
  );
  const [topic, setTopic] = useState(
    recent[0]?.activity || original?.activity || "Port scanning",
  );
  if (!metrics.shared)
    return (
      <Panel title="Federated model required">
        <p>
          {training.running
            ? "Training is in progress. This lab opens automatically after the last round."
            : "Train the three hospitals together to test the shared model against each local model."}
        </p>
        {training.running && (
          <progress value={training.curve.length} max={training.total} />
        )}
        <div className="filters">
          <button className="primary" onClick={() => go(3)}>
            <Network />{" "}
            {training.running ? "View training" : "Go to federated learning"}
          </button>
          {metrics.saved && !training.running && (
            <button
              disabled={busy}
              onClick={() => run(() => request("resume", {}))}
            >
              Load saved global model
            </button>
          )}
        </div>
      </Panel>
    );
  const rows = recent.filter((e) => e.activity === topic);
  const latest = rows[0];

  const simulate = (activity) =>
    run(async () => {
      const record = await request("generate", { activity, varied });
      const result = await request("predict", { ...record, hospital: h });
      setTopic(result.activity);
    });
  return (
    <>
      <div className="fedPair">
        <Panel
          title={"Test global v" + metrics.version}
          extra={
            <Choice
              label="Compare hospital"
              value={site}
              set={setSite}
              items={sites.map((id) => "Hospital " + id)}
            />
          }
        >
          <p>
            Each button sends one synthetic flow to the federated model and{" "}
            {site}’s original model. The local model learned normal traffic and{" "}
            {metrics.specialties[h]}.
          </p>
          <SimulationMode varied={varied} setVaried={setVaried} />
          <Scenarios simulate={simulate} busy={busy} topic={topic} />
          {original && (
            <button
              className="retest"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await replay(original);
                  setTopic(original.activity);
                })
              }
            >
              <RefreshCw size={16} />
              Retest last local flow · {original.activity}
            </button>
          )}
        </Panel>
        <DetectionBars
          metrics={metrics}
          site={site}
          topic={topic}
          setTopic={setTopic}
          rows={rows}
        />
      </div>
      <Panel
        title={"Latest simulation · " + topic}
        extra={
          latest && (
            <button className="text" onClick={() => select(latest)}>
              Inspect flow <ArrowUpRight size={16} />
            </button>
          )
        }
      >
        {latest ? (
          <>
            <div className="equal">
              {[latest.before, latest].map((p, i) => (
                <div key={i} className="resultBox">
                  <div className="between">
                    <Key c={i ? colors[0] : blue}>
                      {i ? stageName(metrics) : site + " · local"}
                    </Key>
                    <b
                      className={p.prediction === topic ? "success" : "mistake"}
                    >
                      {verdict({ ...p, activity: topic })}
                    </b>
                  </div>
                  <div className="between">
                    <h3>{p.prediction}</h3>
                    {p.prediction === topic && (
                      <span>{pct(p.confidence)} confidence</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <small>
              {clock(latest.time)} · Confidence describes one prediction. The
              chart measures how often the model was correct.
            </small>
          </>
        ) : (
          <p>
            Run a {topic.toLowerCase()} simulation to see both predictions for{" "}
            {site}.
          </p>
        )}
      </Panel>
      <History events={recent} go={go} select={select} />
    </>
  );
}

function MapView({ data, go }) {
  const { training: t, events, metrics } = data;
  return (
    <Panel
      title="Hospital network"
      extra={
        <span className="key">
          <Dot />3 connected
        </span>
      }
    >
      <div className="map">
        <button className="server" onClick={() => go(3)}>
          <Server />
          Central server{metrics.version ? " · v" + metrics.version : ""}
          <small>{t.phase}</small>
        </button>
        <svg
          viewBox="0 0 600 90"
          preserveAspectRatio="none"
          className={
            t.running
              ? t.phase === "Sending weights"
                ? "sending"
                : t.phase === "Sharing global model"
                  ? "sharing"
                  : ""
              : ""
          }
        >
          {[
            "M100 90 V60 Q100 45 115 45 H285 Q300 45 300 30 V0",
            "M300 90 V0",
            "M500 90 V60 Q500 45 485 45 H315 Q300 45 300 30 V0",
          ].map((d) => (
            <path key={d} d={d} />
          ))}
        </svg>
        <div className="nodes">
          {sites.map((h) => {
            const e = events.find((x) => x.hospital === h);
            return (
              <button key={h} onClick={() => go(2)}>
                <Hospital />
                <b>Hospital {h}</b>
                <small>
                  {metrics.shared
                    ? "Global v" + metrics.version
                    : "Local · " + metrics.specialties[h]}
                </small>
                <small>
                  <Dot red={e && bad(e)} />
                  {e ? e.prediction : "No records"}
                </small>
              </button>
            );
          })}
        </div>
      </div>
      <p>
        Each light shows the latest prediction. Moving dashes show model weights
        travelling during training.
      </p>
    </Panel>
  );
}
function Training({ data, run, go, busy }) {
  const t = data.training;
  return (
    <>
      <Panel
        title={"Round " + t.round + " of " + t.total}
        extra={
          <button
            className="primary"
            disabled={busy || t.running}
            onClick={() => run(() => request("train", {}))}
          >
            {t.running ? <LoaderCircle className="spin" /> : <Play />}
            {t.running
              ? "Training…"
              : data.metrics.shared
                ? "Continue training"
                : "Start Federated Training"}
          </button>
        }
      >
        <p>
          {t.error || t.phase}
          {data.metrics.version
            ? " · Global v" + data.metrics.version
            : t.running
              ? " · Local models still active"
              : ""}
        </p>
        <progress value={t.curve.length} max={t.total} />
        <p>
          Each hospital trains a neural network and a boosted tree model on its
          own traffic. FedAvg averages the network weights by sample count. The
          shared detector combines that network with all three boosted tree
          models. Every hospital switches to it after the last round.
        </p>
        {!t.running && !data.metrics.shared && data.metrics.saved && (
          <button
            onClick={() => run(() => request("resume", {}))}
            disabled={busy}
          >
            Load saved global model
          </button>
        )}
        {data.metrics.shared && !t.running && (
          <button className="primary" onClick={() => go(6)}>
            Open Federated Attack Lab <ArrowRight size={16} />
          </button>
        )}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Client",
                  "Specialty",
                  "Training flows",
                  "Local validation",
                  "Status",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.clients.map((c, i) => (
                <tr key={i}>
                  <td>Hospital {c.hospital}</td>
                  <td>{data.metrics.specialties[c.hospital]}</td>
                  <td>{c.n}</td>
                  <td>{pct(c.accuracy)}</td>
                  <td>{c.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="trainingViews">
        <Comparison metrics={data.metrics} running={t.running} />
        <div className="equal" style={{ order: t.running ? -1 : 0 }}>
          <MapView data={data} go={go} />
          <Panel title="Global validation accuracy">
            {t.curve.length ? (
              <Plot h={300}>
                <LineChart
                  data={t.curve}
                  margin={{ top: 30, left: -10, right: 25 }}
                >
                  {grid}
                  <XAxis dataKey="round" {...axis} />
                  <YAxis
                    {...axis}
                    domain={["auto", "auto"]}
                    tickFormatter={pct}
                  />
                  <Tooltip
                    formatter={pct}
                    contentStyle={{ background: "#111b2c" }}
                  />
                  <Line
                    dataKey="accuracy"
                    stroke={colors[0]}
                    strokeWidth={3}
                    isAnimationActive={false}
                  />
                </LineChart>
              </Plot>
            ) : (
              <div className="empty">
                <BrainCircuit size={40} />
                <p>Start training to compare rounds.</p>
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
function Comparison({ metrics, running = false }) {
  const [topic, setTopic] = useState("Overall accuracy");
  const overall = topic === "Overall accuracy";
  const score = (m) => {
    if (!m) return null;
    if (overall) return m.accuracy;
    const i = names.indexOf(topic),
      row = m.matrix[i];
    return row[i] / row.reduce((a, b) => a + b, 0);
  };
  const after = score(metrics.shared);
  return (
    <Panel
      title="Before and after federated learning"
      extra={
        <Choice
          label="Compare metric"
          value={topic}
          set={setTopic}
          items={["Overall accuracy", ...names]}
        />
      }
    >
      <p>
        {overall
          ? "Each model is tested on the same 10,500 flows across all seven classes."
          : "Recall measures how many of the same 1,500 " +
            topic +
            " flows each model identified correctly."}{" "}
        {metrics.shared
          ? "All hospitals use the same shared detector."
          : running
            ? "Global scores will appear after training."
            : "Start federated training to see the global scores."}
      </p>
      <div className="scroll">
        <table className="comparison">
          <thead>
            <tr>
              {[
                "Hospital",
                "Local specialty",
                "Before · local",
                "After · global",
                "Change",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sites.map((h) => {
              const before = score(metrics.local[h]);
              const diff = after === null ? null : after - before;
              return (
                <tr key={h}>
                  <td>Hospital {h}</td>
                  <td>{metrics.specialties[h]}</td>
                  {[before, after].map((val, i) => (
                    <td key={i}>
                      {val == null ? (
                        "Pending"
                      ) : (
                        <div className="row">
                          <span>{pct(val)}</span>
                          <div className="track">
                            <div
                              style={{
                                width: pct(val),
                                background: i ? colors[0] : blue,
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </td>
                  ))}
                  <td
                    className={diff > 0 ? "success" : diff < 0 ? "mistake" : ""}
                  >
                    {diff === null
                      ? "—"
                      : (diff > 0 ? "+" : "") + (diff * 100).toFixed(2) + " pp"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <small>
        Change is in percentage points (pp). Local validation uses three
        classes and is scored separately.
      </small>
    </Panel>
  );
}
function Performance({ metrics }) {
  const [name, setName] = useState(metrics.shared ? "Global model" : "Local A");
  const choice = name === "Global model" && !metrics.shared ? "Local A" : name;
  const m =
    choice === "Global model" ? metrics.shared : metrics.local[choice.at(-1)];
  return (
    <>
      <Comparison metrics={metrics} />
      <div className="between">
        <h3>Test results · {choice}</h3>
        <Choice
          label="Inspect model"
          value={choice}
          set={setName}
          items={[
            ...(metrics.shared ? ["Global model"] : []),
            ...sites.map((s) => "Local " + s),
          ]}
        />
      </div>
      <div className="metrics four">
        {["accuracy", "precision", "recall", "f1"].map((k) => (
          <section key={k}>
            <small>
              {k === "accuracy" ? "Accuracy" : "Macro " + k.toUpperCase()}
            </small>
            <strong>{pct(m[k])}</strong>
          </section>
        ))}
      </div>
      {m.fedavg && (
        <StageChart
          models={{ local: metrics.local, fedavg: m.fedavg, improved: m }}
          specialties={metrics.specialties}
        />
      )}
      <Panel
        title="Confusion matrix"
        extra={
          <small>
            {m.count.toLocaleString()} test flows · {choice}
          </small>
        }
      >
        <p>
          Read across each row. The diagonal shows correct predictions. Recall
          tells you how many examples of that class the model identified.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {["Actual ↓ / Predicted →", ...names, "Recall"].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {m.matrix.map((row, i) => {
                const total = row.reduce((a, b) => a + b, 0);
                return (
                  <tr key={i}>
                    <td>{names[i]}</td>
                    {row.map((x, j) => (
                      <td
                        key={j}
                        style={{
                          background:
                            "rgba(" +
                            (i === j ? "54,219,176" : "255,112,125") +
                            "," +
                            (x / total) * 0.45 +
                            ")",
                        }}
                      >
                        {x}
                      </td>
                    ))}
                    <td>{pct(row[i] / total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Where the data comes from">
        <p>
          Balanced subset of{" "}
          <a
            href="https://zenodo.org/records/18923275"
            target="_blank"
            rel="noreferrer"
          >
            NetsLab-5GORAN-IDD ↗
          </a>{" "}
          by Abed Zadeh et al. · CC BY 4.0. The hospitals are simulated. These
          scores describe a 5G testbed, with no clinical or production
          validation.
        </p>
        <p>
          The models use flow statistics, protocol, connection state and source
          and destination ports. Test records are separate from training,
          validation and simulation. Confidence is a score for a single flow.
        </p>
      </Panel>
    </>
  );
}
async function request(path, body) {
  const res = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Request failed");
  return data;
}
function App() {
  const [page, P] = useState(7),
    [data, D] = useState(null),
    [busy, B] = useState(false),
    [err, E] = useState(""),
    [open, O] = useState(false),
    [modal, M] = useState(null),
    [site, setSite] = useState("Hospital A");
  const seq = useRef(0);
  const reload = async () => {
    const id = ++seq.current;
    const d = await request("state");
    if (id === seq.current) D(d);
  };
  async function run(fn) {
    B(true);
    E("");
    try {
      await fn();
      await reload();
    } catch (e) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  useEffect(() => {
    reload().catch((e) => E(e.message));
  }, []);
  useEffect(() => {
    const id = setInterval(
      () => reload().catch((e) => E(e.message)),
      data?.training.running || data?.setup.running || data?.study?.running
        ? 240
        : 3500,
    );
    return () => clearInterval(id);
  }, [data?.training.running, data?.setup.running, data?.study?.running]);
  useEffect(() => {
    if (data && !data.setup.ready && page !== 7 && page !== 8) P(7);
  }, [data?.setup.ready, page]);
  useEffect(() => {
    const close = (e) => {
      if (e.key === "Escape") {
        M(null);
        O(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  function go(i) {
    P(i);
    O(false);
    window.scrollTo(0, 0);
  }
  const props = {
    data,
    run,
    go,
    busy,
    select: M,
    events: data?.events,
    site,
    setSite,
  };
  return (
    <>
      {open && <div className="shade" onClick={() => O(false)} />}
      <aside className={open ? "show" : ""}>
        <div className="brand">
          <span>
            <Activity size={25} strokeWidth={2.6} />
          </span>
          Pulse<span>Guard</span>
        </div>
        <div className="label">Workspace</div>
        {[7, 0, 1, 2, 3, 6, 4, 5, 8].map((i) => {
          const title = pages[i];
          const Icon = icons[i];
          return (
            <React.Fragment key={i}>
              {i === 3 && <div className="label">Intelligence</div>}
              {i === 8 && <div className="label">Experiment</div>}
              <button
                disabled={i < 7 && !data?.setup.ready}
                title={
                  i < 7 && !data?.setup.ready
                    ? "Train all hospitals first"
                    : title
                }
                className={page === i ? "active" : ""}
                onClick={() => go(i)}
              >
                <Icon size={18} />
                {title}
                {((i === 3 && data?.training.running) ||
                  (i === 7 && data?.setup.running) ||
                  (i === 8 && data?.study?.running)) && <Dot />}
              </button>
            </React.Fragment>
          );
        })}
        <div className="asidefoot">
          <div className="row">
            <Database size={17} />
            NetsLab-5GORAN-IDD
          </div>
          <small>Research data · 5G testbed</small>
        </div>
      </aside>
      <main>
        <header>
          <div className="row">
            <button
              className="mobile"
              aria-label="Navigation"
              onClick={() => O(true)}
            >
              <Menu />
            </button>
            <span className="crumb">Healthcare security</span>
            <ChevronRight className="crumb" size={15} />
            {pages[page]}
          </div>
          <div className="row">
            <span className="live">
              <Dot />
              {page === 8
                ? "Separate experiment"
                : data?.setup.ready
                  ? stageName(data.metrics)
                  : data?.setup.running
                    ? "Training locally"
                    : "Dataset setup"}
            </span>
            {data?.setup.ready && page !== 8 && (
              <button disabled={busy} onClick={() => M("reset")}>
                <RotateCcw size={15} />
                Reset demo
              </button>
            )}
          </div>
        </header>
        <article>
          {err && (
            <button className="error" onClick={() => run(async () => {})}>
              {err} · Dismiss
            </button>
          )}
          {!data ? (
            <p>Connecting to the local server…</p>
          ) : (
            <>
              <div className="between heading">
                <div>
                  <h1>
                    {page === 0
                      ? "Security overview"
                      : page === 8
                        ? "Healthcare Federated Learning Security Dashboard"
                        : pages[page]}
                  </h1>
                  <p>
                    {
                      [
                        data.metrics.shared
                          ? "All three simulated hospitals use global v" +
                            data.metrics.version +
                            ". History keeps each original prediction."
                          : "Three simulated hospitals are using independent local models.",
                        "Test a hospital with a synthetic flow. No attack traffic is sent.",
                        "Inspect individual predictions and the features behind them.",
                        "Follow the model from local training to federated averaging.",
                        "Monitor client activity and model exchanges.",
                        "Explore performance on previously unseen research data.",
                        "Compare the shared model with one hospital on the same traffic. No network attacks are sent.",
                        data.setup.ready
                          ? "Browse the three datasets and local validation results."
                          : "Choose training data for each hospital, then train all three models independently.",
                        "Train a separate FedAvg model, find weaker hospitals and test local improvements.",
                      ][page]
                    }
                  </p>
                </div>
                {page === 0 ? (
                  <button className="primary" onClick={() => go(1)}>
                    <FlaskConical size={18} />
                    Run simulation
                  </button>
                ) : page === 4 ? (
                  <button onClick={() => go(3)}>
                    <Network size={18} />
                    Federated training
                  </button>
                ) : null}
              </div>
              {page === 8 ? (
                <Improvement {...props} request={request} />
              ) : page === 7 || !data.setup.ready ? (
                <HospitalSetup
                  {...props}
                  busy={busy || data.study?.running}
                  request={request}
                />
              ) : (
                <>
                  {!data.events.length && page === 0 && (
                    <div className="between emptyBar">
                      <span>
                        History is empty. Simulate a flow or load a sample.
                      </span>
                      <button
                        disabled={busy}
                        onClick={() => run(() => request("demo", {}))}
                      >
                        Load sample
                      </button>
                    </div>
                  )}
                  {page === 0 && <Overview {...props} />}
                  {page === 1 && <Lab {...props} />}
                  {page === 2 && <History events={data.events} select={M} />}
                  {page === 3 && <Training {...props} />}
                  {page === 4 && <MapView {...props} />}
                  {page === 5 && <Performance metrics={data.metrics} />}
                  {page === 6 && <FederatedLab {...props} />}
                </>
              )}
              <footer>
                Federated Learning for Cyber Attack Detection to Enhance
                Security Protection of Cyber Systems in Healthcare
              </footer>
            </>
          )}
        </article>
      </main>
      {modal && (
        <div className="shade dialog" onClick={() => M(null)}>
          <section role="dialog" onClick={(e) => e.stopPropagation()}>
            <div className="between">
              <h3>
                {modal === "reset"
                  ? "Reset demonstration?"
                  : "Detection details"}
              </h3>
              <button aria-label="Close" onClick={() => M(null)}>
                <X size={16} />
              </button>
            </div>
            {modal === "reset" ? (
              <>
                <p>
                  Restore local models to undo federation, or choose New
                  training setup to discard the current dataset selections and
                  fitted models. Both options clear simulation history. Saved
                  weights can only be loaded after training on matching
                  datasets.
                </p>
                <div className="filters">
                  <button
                    className="primary"
                    disabled={busy || data.training.running}
                    onClick={() => {
                      M(null);
                      run(() => request("reset", { scope: "local" }));
                    }}
                  >
                    Restore local models
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => {
                      M(null);
                      run(() => request("reset", { scope: "history" }));
                    }}
                  >
                    Clear history only
                  </button>
                  <button
                    disabled={busy || data.training.running}
                    onClick={() => {
                      M(null);
                      run(async () => {
                        await request("reset", { scope: "setup" });
                        setSite("Hospital A");
                        go(7);
                      });
                    }}
                  >
                    New training setup
                  </button>
                </div>
                {data.training.running && (
                  <p>
                    Wait for training to finish before restoring local models.
                  </p>
                )}
              </>
            ) : (
              <>
                <Detail event={modal} />
                {modal.version !== data.metrics.version && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => run(async () => M(await replay(modal)))}
                  >
                    Retest this flow
                  </button>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
createRoot(document.querySelector("#root")).render(<App />);
