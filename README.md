# Federated Learning for Cyber Attack Detection to Enhance Security Protection of Cyber Systems in Healthcare

PulseGuard is a Windows teaching app for three simulated hospitals. A single Flask process hosts three local learners, a coordinator and a React dashboard. All simulations are in-memory records. No attacks are executed and no patient data is needed.

## Hosted demo

Deploy render.yaml as a Render Blueprint. Sign in over HTTPS with username demo and the generated DEMO_PASSWORD from the service environment. Everyone with access shares one simulation. Use only public sample data. Restarting the service resets the session. Keep one worker and one instance.

## Start on Windows

In this workspace, double-click **start.cmd** or run these PowerShell commands.

```powershell
Set-Location path/to/PulseGuard
.\start.cmd
```

Wait for Flask to report that it is running, then open [http://127.0.0.1:5050](http://127.0.0.1:5050). Stop it with Ctrl+C. If the server is already running, just open the link. Use one server at a time.

The launcher uses the Python runtime installed alongside the project in this workspace. The compiled frontend and dataset subset are included. Each startup opens an untrained setup. The main labs require local training. The separate Hospital Improvement experiment can start directly from the selected datasets. For a copy on another PC, install 64-bit Python 3.12 with the Windows py launcher. Extract the project into a writable folder and run start.cmd. It creates a local environment and downloads Python dependencies. To install manually, run these commands from the project folder.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe backend\app.py
```

## Hospital Improvement experiment

The project folder includes Model-comparison.csv for both dashboards and Hospital-Improvement.csv for the hospital-specific validation and test results. Attack-list.csv is an ordered list of labels. Recorded-flows.csv contains the corresponding input features. Attack-results.csv contains every prediction from that replay.

Choose **Open Hospital Improvement** on Hospital Training. The three sample datasets are already selected. This section has independent models, metrics and replay history. Changing datasets resets the experiment. The main labs remain available separately.

1. **Run FedAvg** trains a four-class neural network for 30 rounds. Each hospital takes one local pass per round, beginning with the same initialization. The coordinator averages network weights and biases by training sample count. The app records each hospital’s local model immediately before the first average. Plain FedAvg is the reference for this experiment.
2. **Check Hospital Performance** evaluates the identical global model on distinct validation sets. Each contains 300 normal flows and 900 flows of that hospital's selected attack. Predictions can be any of the four labels. The hospital score averages F1 for Normal and the assigned attack, giving equal weight to both. A prediction outside these two classes still counts as a miss. Weak hospitals are those with F1 at or below 90%. The dashboard also identifies the lowest score.
3. **Improve Weak Hospital** gives the weaker sites the extra epochs in the table below. Each extra pass applies 20% of its neural weight change. Each site also fits its own boosted tree model using only its training rows. A candidate combines the adapted network with the trees. The hospital checks five factors for the odds of its specialty on its validation flows, trying 1, 0.75, 1.5, 0.5 and 2 in that order. Only a strictly higher validation F1 keeps the local candidate. Skipped and rejected hospitals retain the original network.
4. **Compare Before vs After** runs the final test after the decisions are locked. The bar chart compares one chosen local model, plain FedAvg and the improved global detector on the same 6,000 test flows. The chart also reports the tree contribution without extra epochs. The hospital chart below it compares each site's retained copy with plain FedAvg on that site's test partition. **Save CSV** exports the hospital results, training times and extra epochs. CSV scores use fractions between 0 and 1.

The server averages the retained neural weights by training sample count and combines them with the three tree models. The local factors stay at their hospitals. Only a candidate with at least one accepted update and an increase in the mean hospital validation F1 can power auto-detection. This guard never uses the test set. A failed check leaves auto-detection disabled.

| Initial validation F1 | Extra local epochs |
|---|---:|
| Above 90% | 0 |
| 80% through 90%, inclusive | 2 |
| Below 80% | 4 |

### Run automatic detection

Use **Open simulator → Run auto-detection**. Only the improved global detector is available here. There is no model switch or fallback to an earlier model. Results retain input order and duplicates. Use the label filter, **Mistakes only** and the page controls to inspect the list. **Download results** saves all rows with their features, actual label, prediction, result and model score. The latest successful run stays in memory until the next successful run or experiment reset.

- **Bundled replay.** Recorded-flows.csv contains all 2,400 reserved simulation flows in a deterministic shuffle. Each class contributes 600 rows, including normal traffic to measure false alarms. Attack-results.csv contains the example predictions.
- **Your own recorded flows.** Upload a UTF-8 CSV with the sample header below and one actual label per row. The predictor receives only the feature columns. Use de-identified research examples outside the training, validation and final test splits. Files are limited to 4 MiB and 30,000 rows.
- **An ordered list of attack names.** Upload Attack-list.csv or a single column called label with entries such as DoS, Port scanning, Brute force and Normal. Each name requests a recorded example from the corresponding reserved pool. The pool cycles after 600 requests for a class. This mode demonstrates scenarios. To evaluate your own observed traffic, supply the feature columns too.

**Try one recorded flow** also uses the improved detector. All replay is offline. No packets are sent, no credentials are tried and no uploaded labels train a model.

The experiment is held in memory. Repeating Run FedAvg after comparison, changing the dataset choices, starting a new setup or restarting the server clears this experiment. Save the CSV first if you need it later.

### Results on the bundled samples

Each hospital gets a disjoint test partition with 500 normal flows and 1,500 examples of its assigned attack. Labels construct that specialty benchmark offline. The automatic detector always uses the same improved model for all incoming rows. No row is routed using its label.

| Hospital | Validation F1 before → after | Extra epochs | Test accuracy before → after | Test F1 before → after |
|---|---:|---:|---:|---:|
| A · DoS | 84.59% → 92.84% | 2 | 83.45% → 92.30% | 81.76% → 92.05% |
| B · Port scanning | 99.27% → 99.27% | 0 | 99.10% → 99.10% | 99.05% → 99.05% |
| C · Brute force | 63.61% → 91.29% | 4 | 60.30% → 92.55% | 60.49% → 90.14% |

The retained hospital copies reached 94.65% accuracy over the disjoint specialty partitions. Their average accuracy when each site was given all four classes was 88.52%. Training on this run took 9.291 seconds for plain FedAvg and 23.895 seconds including the trees, extra epochs and second aggregation. Tree fitting accounted for 13.511 seconds. Timings exclude validation and final testing and vary by machine.

The improved global model used for automatic detection is evaluated separately. On the 6,000-row test, plain FedAvg achieved 80.95% overall accuracy and 48.67% brute-force recall. Adding the boosted trees without extra epochs gave 92.62% accuracy and 93.60% brute-force recall. Adding the accepted neural updates gave 92.60% accuracy and 94.00% brute-force recall. Most of the gain came from the trees. The extra epochs slightly reduced overall accuracy in this comparison.

The improved model caught 1,410 of 1,500 brute-force test flows with 82.55% precision and 87.91% class F1. It labeled 255 of 1,500 normal flows as brute force. On the separate 2,400-row replay, it caught 565 of 600 brute-force flows with 79.24% precision and mislabeled 132 normal flows as brute force. It classified 2,201 of 2,400 total rows correctly. The 90% target refers to brute-force recall on these samples. It does not guarantee 90% precision, F1 or future performance. Hospital C’s two-class macro F1 is a different measurement.

## Main dashboard walkthrough

1. Start on **Hospital Training**. The three research samples are already selected. You can download each file, swap samples in the menus or use Upload CSV. Check the label and row counts. If you switch the assignment, each model learns the specialty in its chosen dataset.
2. Press **Train all hospitals**. The networks light up while the server trains three separate models. The progress and validation values update after each completed pass. The drawings illustrate learning. They do not show every neuron or weight. When all models are trained, open **Attack Simulation Lab**.
3. Choose Hospital A with the default sample. With **Fixed examples**, simulate DoS, then port scanning. The latter shows Misclassified and the actual wrong guess. Try the same flows at B and C. Only correct labeled predictions display confidence. The normal class is learned by all three. Try **Varied examples** for other records. Random activity always varies.
4. Go to **Federated Learning** and start training. During the 30 rounds the application continues to serve the previously active models. When the global model is deployed, all hospitals use it.
5. In **Federated Attack Lab**, select Hospital A, retest its last local flow and compare the original and global results. Open **Model Performance**, select **Global model**, then find **Detection and false alarms**. Start with **Brute force** to see how many attacks each model caught and how many normal flows it flagged. In Overview Dashboard, Load sample is available when history is empty. It simulates a 30-minute history using varied records.
6. **Reset demo** offers three choices. Clear history only keeps all models active. Restore local models stops using the shared model and clears events. New training setup clears the current selections, models and history, making the dataset controls available again. Restarting the server also returns to setup. Saved global weights stay on disk for manual loading after training on matching data.

## CSV input

The files data/Hospital-A.csv, data/Hospital-B.csv and data/Hospital-C.csv are ready-to-use training samples. The same files can be downloaded in the app. Use UTF-8, one flow per row, with the following header.

```csv
duration,src_bytes,dst_bytes,src_pkts,dst_pkts,src_ip_bytes,dst_ip_bytes,dst_port,proto,conn_state,src_port,label
```

- Duration is in seconds. Enter nonnegative whole numbers for counts, bytes and both ports (0–65535). Use tcp, udp or icmp. Supported states are S0, S1, SF, REJ, S2, S3, RSTO, RSTR, RSTOS0, RSTRH, SH, SHR and OTH. Legacy CSVs that omit src_port use 0 for that feature. This may reduce detection quality.
- Use Normal plus one of DoS, Port scanning or Brute force in each CSV. Numeric labels 0, 1, 2, 3 follow that same order. Supply at least two distinct rows per class, preferably many more. Assign different specialties to cover all three attacks. The limit per CSV is 4 MiB and 30,000 rows. Exact duplicates are removed. Conflicting labels, rows shared between hospitals and matches with reserved evaluation or simulation features are rejected.
- Use de-identified research flows only. The local Flask process receives uploads in memory. The simulated clients share network weights, fitted tree models, class counts and validation scores. The coordinator does not pool training rows. This is a single-machine teaching setup without physical isolation or secure multi-hospital data handling.
- Uploaded training rows replace that hospital's training subset. Local validation still uses the corresponding two-class research holdout. All four-class testing and lab examples still come from the bundled research dataset. Results may differ on other data.

## Federated Attack Lab

After training finishes, click **Open Federated Attack Lab** or use the sidebar. Choose a hospital for comparison, then simulate normal traffic, DoS, port scanning, brute force or a random scenario. Each run uses a single synthetic flow. The shared model and the chosen hospital's original model both classify those same features. The comparison uses the scenario label as ground truth. Selecting a different hospital changes the local model, while the federated model stays the same across all sites.

- **Test set** compares the percentage of correctly classified flows among 1,500 held-out examples of the selected category. This is recall for that class. The dropdown changes the comparison without adding events. Test scores remain fixed until the model changes.
- **Lab runs** compares results for the selected hospital, category and global version across both labs. Each simulation or replay counts once. Automatically generated dashboard history is excluded. With one run a bar can only be 0% or 100%. Replaying a flow repeats that observation and does not add independent test evidence.
- **Change** subtracts local recall from federated recall in percentage points. A negative value means the hospital's specialist did better on this category. The percentages beside individual predictions show confidence for one flow.

For example, select Hospital A and simulate port scanning. Compare both bars, then choose Hospital B to see how its port-scanning specialist compares with the same global model. Use Inspect flow to see the inputs. All simulations stay inside the app.

## What the model learns

With the default samples each client has 6,000 normal training records plus 18,000 examples of one attack. Hospital A specializes in DoS, B in port scanning and C in brute force. The exact records are disjoint. Each has 1,200 separate local validation records.

Each client initializes an identical four-output scikit-learn MLP with an 80-unit tanh hidden layer and a shared random seed. The four output positions ensure that the same parameters refer to the same classes. Each model learns only from its own two observed labels for 60 local passes. No global weights are loaded or averaged at startup. The inputs use the same fixed log scaling, packet features and one-hot indicators. Source port is scaled to 0–1 and also encoded in 64 equal-width bins for the neural network. Local inference is restricted to the two labels observed by that client. This makes an unfamiliar attack impossible to name correctly before federation. A local model can still flag that record as suspicious and give it the wrong category. The global model can choose from all four labels. The scenario label is used only after prediction to check the outcome. Remember this constraint when comparing local and global scores.

The shared detector combines two types of model.

1. **FedAvg neural network.** On the first federated round each client updates a copy of its independent model. The server computes a sample-weighted average of the three sets of network weights and biases. In subsequent rounds every client starts from the same averaged weights. Each update uses one shuffled pass of partial_fit with constant learning rate 0.01 and SGD with zero momentum.
2. **Local boosted trees.** Each hospital fits a histogram gradient boosting classifier for up to 350 iterations on the local training data. The trees use the continuous source port and the other encoded features. The three tree models remain separate. Only compatible neural parameters enter FedAvg.

Each prediction combines the neural log probabilities (15%) with attack-versus-normal tree log odds (85%). These odds are corrected for the local training class ratio. A factor of 2.25 on brute-force odds favors recall. The detector applies softmax to the combined scores. These settings were selected on validation data, and the same calculation runs on every flow. The resulting scores have no probability calibration guarantee. The additional weight on brute force can produce more false alarms.

The learning curve shows the weighted mean accuracy of the combined detector on the three validation splits. The local validation column scores the individual client network before aggregation. Its two-class data is easier than the four-class test. **FedAvg** in Model Performance evaluates the same averaged network without the trees, so you can see the effect of adding them.

After the last round all hospitals receive identical network weights and use the same read-only trees. Continue training runs another 30 rounds of FedAvg with those trees held fixed. Each completed run saves its network weights to data/trained-global.npz. The next run replaces that checkpoint. With local models active, Load saved global model checks the dataset hash, restores the averaged network and deterministically rebuilds the trees from matching local data if needed. An older checkpoint from a different feature layout or dataset cannot load. The original local models remain unchanged for replay and reset.

## Dataset and attribution

The original [NetsLab-5GORAN-IDD research deposit](https://zenodo.org/records/18923275) is by Farah Abed Zadeh, Alan Civciss, Vidura Ravihansa Wickrama Arachchilage, Chamara Sandeepa and Madhusanka Liyanage. See [IEEE Data Descriptions, 2025](https://doi.org/10.1109/IEEEDATA.2025.3614167). Adapted under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). No endorsement is implied.

Source file [Network_Dataset.csv](https://zenodo.org/records/18923275/files/Network_Dataset.csv) is 227,184,406 bytes. Published MD5 68d0a0c964a1134aca5bd1a287170315 matched the download. The included data/flows.csv.gz contains a filtered, deduplicated, balanced sample with mapped labels and split assignments. No IP addresses, unique IDs, attack names or traffic labels enter the classifier.

| Output | Source selection |
|---|---|
| Normal | traffic_type equals 0 |
| DoS | dos category, excluding ddos |
| Port scanning | probe with portscan_tcp or portscan_udp |
| Brute force | bruteforce with ssh or ftp |

Per class, the project uses 18,000 training, 900 validation, 1,500 test and 600 replay rows. Seed 37 controls sampling. The expanded dataset preserves all previously selected rows and partitions and restores the source port from the original file. A further 12,000 disjoint training rows per class come from the unused portion of that file. Duplicate and conflicting flows are removed using the original ten features before splitting. No test rows were moved into training. The source file is grouped by class, so row sequence, addresses, unique IDs and labels are excluded from the features. Ports may carry testbed-specific patterns and related connections can appear across partitions. Independent evaluation is needed before making any real-world claim.

A fixed example is the reserved flow nearest the median encoded feature vector in its scenario pool. No model score is used to choose these examples. The varied mode perturbs the duration of a randomly drawn reserved flow. Guided DoS samples have at least ten outgoing packets and no returning packets. Guided brute-force examples use destination ports 21 or 22. Random draws from the full simulation pool. These choices make the guided examples easier to interpret. The hospital selects the model. Neither the hospital ID nor the chosen scenario enters the neural network. Suspicious totals and charts count model flags. The dashboard separately counts correctly identified attack categories. The lab marks any wrong labeled prediction as Misclassified and shows the underlying predicted class. Raw scores remain available through the API.

## Interpreting results

Each model saw the same 6,000 held-out flows at evaluation only. Results from a fresh run follow.

| Model | Overall accuracy | DoS recall | Port scanning recall | Brute force recall |
|---|---:|---:|---:|---:|
| Local A | 45.93% | 94.40% | 0% | 0% |
| Local B | 49.80% | 0% | 99.93% | 0% |
| Local C | 38.27% | 0% | 0% | 94.33% |
| FedAvg alone after 30 rounds | 83.13% | 84.13% | 99.87% | 51.47% |
| Shared detector after 30 rounds | 92.70% | 94.73% | 99.40% | 93.53% |

These results refer to the main dashboard, where each local network completes 60 training epochs before federation. That differs from the independent Hospital Improvement experiment. The main detector achieved 93.02% macro precision, 92.70% macro recall and 92.72% macro F1.

| Model | Brute force caught | Brute force precision | Normal flagged as brute force | Normal flagged as any attack |
|---|---:|---:|---:|---:|
| Local C | 1,415 | 34.49% | 619 | 619 |
| FedAvg alone | 772 | 95.78% | 24 | 44 |
| Shared detector | 1,403 | 83.17% | 243 | 253 |

The shared detector raised brute-force recall from 77.67% in the previous project version to 93.53% on the same test flows. Normal examples mislabeled as brute force increased from 95 to 243. The source records describe individual connections without login histories. Background traffic in attack captures can resemble normal flows. The test set has been inspected during development.

The source is a 5G lab testbed. These results do not establish hospital security performance. Synthetic simulations are demonstrations only. The application does not inspect live networks. The single-process design simulates local training boundaries with a shared file and separate client objects. There is no physical isolation, secure aggregation, differential privacy or authentication. Keep Flask on localhost and do not use private clinical data.

## Development

- backend/model.py contains preprocessing, the neural network, FedAvg, local boosted trees, prediction, persistence and simulation.
- backend/batch.py validates batches, selects recorded flows and exports predictions. frontend/Detection.jsx contains the comparison chart and the replay panel.
- backend/improvement.py contains the separate baseline, F1 rule, local adaptation, rollback, test comparison, simulation and CSV export.
- frontend/Improvement.jsx and improvement.css contain the separate dashboard.
- backend/app.py contains the local REST API and training worker.
- backend/prepare.py reproduces the subset. Run only when rebuilding data. It downloads the original CSV or accepts its local path as the first argument. Move existing weights aside before rebuilding.
- backend/test_demo.py tests split separation, weighted averaging, actual parameter changes, validation and scenario-independent predictions.
- frontend/src.jsx and style.css contain React components and styling. The production build is in frontend/dist.

With a standard virtual environment, run tests and optionally rebuild the data from the project folder.

```powershell
.\.venv\Scripts\python.exe backend\test_demo.py
.\.venv\Scripts\python.exe backend\test_improvement.py
# Optional dataset rebuild
.\.venv\Scripts\python.exe backend\prepare.py
```

In the original workspace you can run tests with `..\work\py\python.exe -B backend\test_demo.py`. To edit the UI, install Node.js 22 and use the following in another PowerShell window while Flask runs.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run build
npm.cmd run dev
```

Vite proxies API calls to Flask. Refresh the Flask page after rebuilding. The prebuilt app requires no Node installation.

GET /api/sample/A (or B, C) downloads a training CSV. POST /api/dataset accepts {"site":"A","source":"B"} to assign a sample, or source "upload" with filename and csv text. POST /api/local/train with {} starts training. GET /api/state includes setup, progress, metrics, events, study and federated status. POST /api/reset with {"scope":"setup"} returns to the initial screen.

POST /api/improvement/run with {} starts a new study. Wait until study.running is false in GET /api/state. Then POST {} to /api/improvement/check, /api/improvement/improve and /api/improvement/compare in order. GET /api/improvement/results.csv exports the comparison. POST /api/improvement/simulate accepts {"activity":"Random attack"}. POST /api/improvement/batch accepts {} for the complete sample or {"csv":"..."} for a file. Both endpoints require the improved detector. GET /api/improvement/flows.csv downloads the sample. GET /api/improvement/batch returns the current row list and GET /api/improvement/batch.csv downloads it.

GET endpoints under /api are state, stats, history, metrics and training. POST generate accepts an activity from Normal, DoS, Port scanning, Brute force or Random, and optional boolean varied. Pass its returned JSON plus hospital A, B or C to POST predict. POST train, resume, reset and demo accept an empty JSON object. Reset defaults to local models. Send {"scope":"history"} to clear events only. The training endpoint returns HTTP 202 on start and 409 if already running.
