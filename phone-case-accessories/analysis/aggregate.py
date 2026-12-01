"""Aggregate worker JSON -> normalized CSV, summary JSON and PNG charts.

Usage: python3 -I analysis/aggregate.py   (run from phone-case-accessories/)
"""
import csv, glob, json, os, sys, collections
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
from normalize import canonical

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, OUT, CH = (os.path.join(ROOT, d) for d in ("raw", "data", "charts"))
os.makedirs(OUT, exist_ok=True); os.makedirs(CH, exist_ok=True)

CHANNEL = {
    "w01": "Reddit", "w02": "Reddit", "w13": "Reddit",
    "w03": "Amazon & retail", "w04": "YouTube / TikTok / IG", "w05": "Crowdfunding",
    "w06": "Etsy / Pinterest / fashion", "w07": "Tech press & forums",
    "w08": "Niche user communities", "w09": "Q&A / Product Hunt / HN",
    "w10": "Surveys & market data", "w11": "Global markets (JP/KR/CN/IN/EU)",
    "w12": "Patents & concept design", "w14": "Brand catalogs",
    "w15": "Complaint threads & reviews", "w16": "Android & foldable forums",
    "w17": "Gift guides & listicles", "w18": "Materials & health",
    "w19": "2026 trend coverage", "w20": "EDC / minimalist / ADHD",
}
CAT_LABEL = {
    "storage": "Storage (cards, cash, keys)", "stand_mount": "Stands & mounts",
    "grip_carry": "Grip & carry", "power_charging": "Power & charging",
    "protection": "Protection", "camera": "Camera & creator", "audio": "Audio",
    "tools_utility": "Tools & utility", "tech_smart": "Tech / smart",
    "health_safety": "Health & safety", "aesthetic_personal": "Aesthetic & personal",
    "other": "Other / materials",
}

# ---------------------------------------------------------------- load
rows, excluded, queries = [], 0, 0
for f in sorted(glob.glob(os.path.join(RAW, "w*.json"))):
    d = json.load(open(f))
    wid = os.path.basename(f)[:3]
    queries += len(d.get("queries_run", []))
    for r in d["records"]:
        name, cat = canonical(r.get("feature", ""))
        if name is None:
            excluded += 1
            continue
        if name.startswith("UNMAPPED:"):
            name, cat = name[9:].capitalize(), r.get("category", "other")
        sig = (r.get("signal") or "").lower()
        sig = sig if sig in ("want", "praise", "complaint", "idea") else "praise"
        try:
            w = max(1, min(5, int(r.get("weight", 1))))
        except Exception:
            w = 1
        rows.append(dict(worker=wid, channel=CHANNEL.get(wid, wid), feature=name,
                         category=cat, raw_feature=r.get("feature", ""),
                         platform=r.get("platform", ""), source_url=r.get("source_url", ""),
                         evidence=r.get("evidence", ""), signal=sig, weight=w,
                         region=r.get("region", ""), segment=r.get("segment", ""),
                         pain=r.get("pain", "")))

with open(os.path.join(OUT, "records_normalized.csv"), "w", newline="") as fh:
    wr = csv.DictWriter(fh, fieldnames=list(rows[0].keys())); wr.writeheader(); wr.writerows(rows)

# ---------------------------------------------------------------- aggregate
feat = collections.defaultdict(lambda: dict(n=0, w=0, ch=set(), urls=set(), sig=collections.Counter(), cat=None, raw=set()))
for r in rows:
    f = feat[r["feature"]]
    f["n"] += 1; f["w"] += r["weight"]; f["ch"].add(r["channel"]); f["urls"].add(r["source_url"])
    f["sig"][r["signal"]] += 1; f["cat"] = f["cat"] or r["category"]; f["raw"].add(r["raw_feature"])

summary = []
for k, v in feat.items():
    summary.append(dict(feature=k, category=v["cat"], mentions=v["n"], weighted=v["w"],
                        channels=len(v["ch"]), sources=len(v["urls"]),
                        want=v["sig"]["want"], praise=v["sig"]["praise"],
                        complaint=v["sig"]["complaint"], idea=v["sig"]["idea"],
                        channel_list="; ".join(sorted(v["ch"])),
                        examples=" | ".join(sorted(v["raw"])[:6])))
summary.sort(key=lambda s: (-s["mentions"], -s["channels"]))
with open(os.path.join(OUT, "feature_summary.csv"), "w", newline="") as fh:
    wr = csv.DictWriter(fh, fieldnames=list(summary[0].keys())); wr.writeheader(); wr.writerows(summary)

n_channels = len(set(r["channel"] for r in rows))
rare = [s for s in summary if s["mentions"] <= 4 or s["channels"] <= 1]
rare_set = {s["feature"] for s in rare}
stats = dict(records=len(rows), excluded=excluded, raw_total=len(rows) + excluded, queries=queries,
             features=len(summary), channels=n_channels, workers=len(glob.glob(os.path.join(RAW, "w*.json"))),
             sources=len(set(r["source_url"] for r in rows)), rare=len(rare))
json.dump(dict(stats=stats, summary=summary), open(os.path.join(OUT, "summary.json"), "w"), indent=1)

# ---------------------------------------------------------------- chart style (reference palette, light)
BLUE, ORANGE, AQUA, YELLOW = "#257de0", "#f47230", "#00b894", "#f2a600"
TXT, TXT2, GRID = "#191919", "#666666", "#e6e6e6"
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10, "axes.edgecolor": GRID,
                     "axes.labelcolor": TXT2, "xtick.color": TXT2, "ytick.color": TXT,
                     "axes.spines.top": False, "axes.spines.right": False, "axes.titleweight": "bold",
                     "axes.titlesize": 13, "axes.titlelocation": "left", "figure.dpi": 100})

def save(fig, name):
    fig.savefig(os.path.join(CH, name), dpi=200, bbox_inches="tight", facecolor="white")
    plt.close(fig)

# 1. Top 25 features by mentions, annotated with channel breadth
top = summary[:25][::-1]
fig, ax = plt.subplots(figsize=(9, 9))
ax.barh([s["feature"] for s in top], [s["mentions"] for s in top], color=BLUE, height=0.62)
for i, s in enumerate(top):
    ax.text(s["mentions"] + 1, i, f'{s["mentions"]}  ·  {s["channels"]}/{n_channels} channels',
            va="center", fontsize=8.5, color=TXT2)
ax.set_xlabel("Mentions (one source × one feature)"); ax.grid(axis="x", color=GRID); ax.set_axisbelow(True)
ax.set_xlim(0, max(s["mentions"] for s in top) * 1.28)
ax.set_title("Most-repeated phone case features")
save(fig, "01_top_features.png")

# 2. Channel heatmap: top 20 features x channels
chs = sorted(set(r["channel"] for r in rows))
top20 = [s["feature"] for s in summary[:20]]
mat = [[sum(1 for r in rows if r["feature"] == f and r["channel"] == c) for c in chs] for f in top20]
cmap = LinearSegmentedColormap.from_list("seqblue", ["#f4f8fd", "#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"])
fig, ax = plt.subplots(figsize=(13, 8))
im = ax.imshow(mat, cmap=cmap, aspect="auto")
ax.set_xticks(range(len(chs))); ax.set_xticklabels(chs, rotation=40, ha="right", fontsize=8.5)
ax.set_yticks(range(len(top20))); ax.set_yticklabels(top20, fontsize=9)
for i, row in enumerate(mat):
    for j, v in enumerate(row):
        if v: ax.text(j, i, v, ha="center", va="center", fontsize=7.5, color="white" if v >= 6 else TXT)
ax.set_xticks([x - .5 for x in range(1, len(chs))], minor=True); ax.set_yticks([y - .5 for y in range(1, len(top20))], minor=True)
ax.grid(which="minor", color="white", linewidth=2); ax.tick_params(which="minor", length=0)
for s in ax.spines.values(): s.set_visible(False)
ax.set_title("Where each top feature shows up (mentions per channel)")
cb = fig.colorbar(im, ax=ax, shrink=.6); cb.outline.set_visible(False)
save(fig, "02_channel_heatmap.png")

# 3. Category share
cc = collections.Counter(r["category"] for r in rows)
cats = sorted(cc, key=cc.get)
fig, ax = plt.subplots(figsize=(8, 5))
ax.barh([CAT_LABEL.get(c, c) for c in cats], [cc[c] for c in cats], color=BLUE, height=.6)
for i, c in enumerate(cats):
    ax.text(cc[c] + 2, i, f'{cc[c]} ({100*cc[c]/len(rows):.0f}%)', va="center", fontsize=9, color=TXT2)
ax.set_xlim(0, max(cc.values()) * 1.2); ax.grid(axis="x", color=GRID); ax.set_axisbelow(True)
ax.set_title("Mentions by accessory category")
save(fig, "03_category_share.png")

# 4. Signal mix for top 15 (100% stacked)
top15 = summary[:15][::-1]
sigs = [("want", "Want", BLUE), ("praise", "Praise", AQUA), ("complaint", "Complaint", ORANGE), ("idea", "Idea / concept", YELLOW)]
fig, ax = plt.subplots(figsize=(9, 7))
left = [0] * len(top15)
for key, lab, col in sigs:
    vals = [100 * s[key] / s["mentions"] for s in top15]
    ax.barh([s["feature"] for s in top15], vals, left=left, color=col, label=lab, height=.62, edgecolor="white", linewidth=1.5)
    left = [a + b for a, b in zip(left, vals)]
ax.set_xlim(0, 100); ax.set_xlabel("% of mentions")
ax.legend(ncol=4, loc="upper left", bbox_to_anchor=(0, 1.06), frameon=False, fontsize=9)
ax.set_title("What people say about the top features", pad=28)
save(fig, "04_signal_mix.png")

# 5. Most complained-about features
comp = sorted([s for s in summary if s["complaint"] >= 2], key=lambda s: s["complaint"])[-15:]
fig, ax = plt.subplots(figsize=(8, 6))
ax.barh([s["feature"] for s in comp], [s["complaint"] for s in comp], color=ORANGE, height=.6)
for i, s in enumerate(comp):
    ax.text(s["complaint"] + .3, i, f'{s["complaint"]}  ({100*s["complaint"]/s["mentions"]:.0f}% of its mentions)', va="center", fontsize=8.5, color=TXT2)
ax.set_xlim(0, max(s["complaint"] for s in comp) * 1.45); ax.grid(axis="x", color=GRID); ax.set_axisbelow(True)
ax.set_title("Most complained-about features")
save(fig, "05_complaints.png")

# 6. Long tail: rank-frequency of all clusters
fig, ax = plt.subplots(figsize=(11, 4.5))
ns = [s["mentions"] for s in summary]
cols = [BLUE if i < 10 else (ORANGE if s["feature"] in rare_set else "#84b9f3") for i, s in enumerate(summary)]
ax.bar(range(len(ns)), ns, color=cols, width=.8)
ax.set_xlabel(f"{len(summary)} feature clusters, ranked"); ax.set_ylabel("Mentions")
ax.set_xticks([]); ax.grid(axis="y", color=GRID); ax.set_axisbelow(True)
head = sum(ns[:10]) / sum(ns)
ax.text(5, max(ns) * .9, f"Top 10 = {head:.0%} of all mentions", fontsize=10, color=TXT)
ax.text(len(ns) * .62, max(ns) * .35, f"{len(rare)} unique clusters (orange):\n≤4 mentions or only one channel", fontsize=10, color=ORANGE)
ax.set_title("The long tail: a few dominant features, many one-off ideas")
save(fig, "06_long_tail.png")

# 7. Rare / unique ideas lollipop grouped by category
rr = sorted(rare, key=lambda s: (CAT_LABEL.get(s["category"], s["category"]), -s["mentions"], s["feature"]))[::-1]
fig, ax = plt.subplots(figsize=(9, max(6, .3 * len(rr))))
ys = range(len(rr))
ax.hlines(ys, 0, [s["mentions"] for s in rr], color="#cfcfcf", linewidth=1.5)
ax.scatter([s["mentions"] for s in rr], ys, color=ORANGE, s=50, zorder=3, edgecolor="white", linewidth=1.5)
ax.set_yticks(list(ys)); ax.set_yticklabels([f'{s["feature"]}  [{CAT_LABEL.get(s["category"], s["category"]).split(" (")[0]}]' for s in rr], fontsize=8.5)
ax.set_xlim(0, 7.8); ax.set_xticks(range(1, 8)); ax.set_xlabel("Mentions")
ax.set_title("Most unique ideas (≤4 mentions or found in only one channel)")
save(fig, "07_unique_ideas.png")

# 8. Breadth vs volume scatter
fig, ax = plt.subplots(figsize=(10, 6.5))
xs = [s["channels"] for s in summary]; ys2 = [s["mentions"] for s in summary]
ax.scatter(xs, ys2, s=40, color=BLUE, alpha=.75, edgecolor="white", linewidth=1)
OFF = {"Kickstand / built-in stand": (6, -10), "Crossbody strap / lanyard": (-8, 6), "Cooling fan / heat dissipation": (6, -9),
       "E-ink second screen": (-6, 6), "Built-in screen protector": (6, 2)}
for s in summary[:12]:
    dx, dy = OFF.get(s["feature"], (5, 3))
    ax.annotate(s["feature"], (s["channels"], s["mentions"]), xytext=(dx, dy), textcoords="offset points", fontsize=8, color=TXT,
                ha="right" if dx < 0 else "left")
ax.set_yscale("log"); ax.set_xlabel(f"Channels mentioning it (of {n_channels})"); ax.set_ylabel("Mentions (log)")
ax.grid(color=GRID); ax.set_axisbelow(True)
ax.set_title("Breadth vs. volume: consensus features sit top-right")
save(fig, "08_breadth_vs_volume.png")

# 9. Regional (w11) and segment (w08) highlights
for key, fname, title in (("region", "09_regions.png", "Global markets: features by region"),
                           ("segment", "10_segments.png", "Niche user groups: features by segment")):
    sub = [r for r in rows if r[key]]
    if not sub: continue
    groups = [g for g, _ in collections.Counter(r[key] for r in sub).most_common(8)]
    feats = [f for f, _ in collections.Counter(r["feature"] for r in sub).most_common(12)]
    m = [[sum(1 for r in sub if r[key] == g and r["feature"] == f) for g in groups] for f in feats]
    fig, ax = plt.subplots(figsize=(1.1 * len(groups) + 4, 6))
    ax.imshow(m, cmap=cmap, aspect="auto")
    ax.set_xticks(range(len(groups))); ax.set_xticklabels([{"sea": "SE Asia", "mena": "Middle East", "latam": "LatAm"}.get(g, g.title()) for g in groups], rotation=30, ha="right")
    ax.set_yticks(range(len(feats))); ax.set_yticklabels(feats, fontsize=9)
    for i, row in enumerate(m):
        for j, v in enumerate(row):
            if v: ax.text(j, i, v, ha="center", va="center", fontsize=8, color="white" if v >= 4 else TXT)
    for s in ax.spines.values(): s.set_visible(False)
    ax.set_title(title)
    save(fig, fname)

print(json.dumps(stats))
for s in summary[:30]:
    print(s["mentions"], s["channels"], s["weighted"], s["complaint"], s["feature"])
print("RARE:", [s["feature"] for s in rare])
