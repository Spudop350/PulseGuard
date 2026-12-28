"""Hospital-specific training data. The research holdouts are never accepted as training input."""
import csv
import hashlib
import io
from model import DATA, FEATURES, LEGACY_FEATURES, NUM, PROTOCOLS, STATES, LABELS, SITES
import pandas as pd

COLUMNS = FEATURES + ["label"]
MAX_FILE = 4 * 1024 * 1024
LIMIT = 30000


ALIASES = {name.lower().replace(" ", ""): i for i, name in enumerate(LABELS)}
ALIASES.update({str(i): i for i in range(len(LABELS))})
ALIASES.update({"benign": 0, "portscan": 2})


def label_id(value):
    token = str(value).strip().lower().replace(" ", "").replace("_", "").replace("-", "")
    if token not in ALIASES:
        raise ValueError("Supported labels: " + ", ".join(LABELS))
    return ALIASES[token]


def parse_csv(raw, *, evaluation=False):
    if not isinstance(raw, str) or not raw or len(raw.encode("utf-8")) > MAX_FILE:
        raise ValueError("Choose a nonempty UTF-8 CSV up to 4 MiB.")
    try:
        reader = csv.reader(io.StringIO(raw.lstrip("\ufeff")), strict=True)
        headers = [s.strip().lower() for s in next(reader)]
        if len(headers)!=len(set(headers)) or set(headers) not in (set(COLUMNS),set(LEGACY_FEATURES+["label"])):
            raise ValueError("Use the sample CSV headers exactly. Do not include identifiers or extra columns.")
        records = []
        for row in reader:
            if not row:
                continue
            if len(row)!=len(headers) or any(not s.strip() for s in row):
                raise ValueError(f"Check empty or extra fields at line {reader.line_num}.")
            if len(records) >= LIMIT:
                raise ValueError("Use at most 30,000 rows per hospital.")
            records.append(row)
    except (csv.Error, StopIteration) as exc:
        raise ValueError("Invalid CSV. Download a sample to check the format.") from exc
    df = pd.DataFrame(records,columns=headers)
    if "src_port" not in df:
        df["src_port"]=0   # Compatibility with earlier ten-feature CSVs.
    df=df[COLUMNS]
    if df.empty:
        raise ValueError("The CSV needs data rows.")
    for k in NUM+["src_port"]:
        try:
            col = df[k].astype(float)
        except (ValueError,OverflowError) as exc:
            raise ValueError(f"Invalid {k}. Use numeric values.") from exc
        if not col.between(0,65535 if k.endswith("_port") else 1e16).all():
            raise ValueError(f"Invalid {k}. Use nonnegative numbers and ports up to 65535.")
        if k!="duration" and (col%1!=0).any():
            raise ValueError(f"Use whole numbers for {k}.")
        df[k]=col
    df["proto"]=df.proto.str.strip().str.lower()
    df["conn_state"]=df.conn_state.str.strip().str.upper()
    if not df.proto.isin(PROTOCOLS).all() or not df.conn_state.isin(STATES).all():
        raise ValueError("Unsupported protocol or connection state. Check the CSV guide.")
    df["label"]=df.label.map(label_id)
    if evaluation:
        return df  # Preserve every supplied row and its original position.
    labels=set(df.label)
    if 0 not in labels or len(labels)!=3:
        raise ValueError("Each hospital needs Normal and exactly two attack categories.")
    df=df.drop_duplicates().reset_index(drop=True)
    if df.duplicated(FEATURES).any():
        raise ValueError("Identical flows have conflicting labels.")
    if df.label.value_counts().min()<2:
        raise ValueError("Include at least two distinct flows of each label.")
    return df


def keys(df):
    # Canonical numeric types match uploaded rows to the bundled evaluation sets.
    # Always match even old CSVs without source port against the reserved rows.
    canonical=df[LEGACY_FEATURES].astype({k:float for k in NUM})
    return set(pd.util.hash_pandas_object(canonical,index=False).tolist())


class Catalog:
    def __init__(self):
        self.data=pd.read_csv(DATA,float_precision="round_trip")
        self.reserved=keys(self.data[self.data.split!="train"])
        self.samples={h:self.data.loc[(self.data.site==h)&(self.data.split=="train"),COLUMNS].copy()
                      for h in SITES}
        self.frames={}
        self.info={}
        self.fingerprints={}
        for h in SITES:
            self.select(h,h)

    def download(self,h):
        df=self.samples[h].copy()
        df["label"]=df.label.map(dict(enumerate(LABELS)))
        return df.to_csv(index=False,lineterminator="\n")

    def select(self,site,source,raw=None,filename=None):
        if site not in list(SITES):
            raise ValueError("Choose Hospital A, B or C.")
        if source=="upload":
            df=parse_csv(raw)
            if not isinstance(filename,str) or not filename.lower().endswith(".csv"):
                raise ValueError("Choose a .csv file.")
            filename=filename[:100]
        elif source in list(SITES):
            df=self.samples[source]
            filename=f"Hospital-{source}.csv"
        else:
            raise ValueError("Unknown dataset.")
        fingerprint=keys(df)
        if fingerprint & self.reserved:
            raise ValueError("This file includes reserved test, validation or lab rows. Remove them before training.")
        counts={LABELS[i]:int(n) for i,n in df.label.value_counts().sort_index().items() if i}
        self.frames[site]=df
        self.fingerprints[site]=fingerprint
        self.info[site]=dict(hospital=site,source=source,filename=filename,attack=" + ".join(counts),attackCounts=counts,
                             normal=int((df.label==0).sum()),attacks=int((df.label!=0).sum()),n=len(df))

    def issue(self):
        if {a for v in self.info.values() for a in v["attackCounts"]} != set(LABELS[1:]):
            return "Assign each of the six attack categories to exactly one hospital."
        if any(self.fingerprints[a] & self.fingerprints[b] for a,b in ("AB","AC","BC")):
            return "Two hospitals share training rows. Use distinct records for each hospital."
        return None

    def digest(self):
        digest=hashlib.sha256(b"pulseguard-local-setup-1"+DATA.read_bytes())
        for site in SITES:
            digest.update(self.frames[site].to_csv(index=False).encode())
        return digest.hexdigest()

