"""Build report.html (theme-aware, self-contained) and REPORT.md from data/.

Run from phone-case-accessories/:  python3 -I analysis/build_report.py
"""
import csv, json, os, collections, html

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = json.load(open(os.path.join(ROOT, "data", "summary.json")))
ST, S = D["stats"], D["summary"]
rows = list(csv.DictReader(open(os.path.join(ROOT, "data", "records_normalized.csv"))))
stats_raw = json.load(open(os.path.join(ROOT, "raw", "w10_surveys_market.json")))["stats"]
E = html.escape
BY = {s["feature"]: s for s in S}
N_CH = ST["channels"]
rare = [s for s in S if s["mentions"] <= 4 or s["channels"] <= 1]
top10_share = sum(s["mentions"] for s in S[:10]) / sum(s["mentions"] for s in S)

CAT = {"storage": "Storage", "stand_mount": "Stands & mounts", "grip_carry": "Grip & carry",
       "power_charging": "Power & charging", "protection": "Protection", "camera": "Camera & creator",
       "audio": "Audio", "tools_utility": "Tools & utility", "tech_smart": "Tech / smart",
       "health_safety": "Health & safety", "aesthetic_personal": "Aesthetic & personal", "other": "Other / materials"}

def ex(feature):
    rs = sorted([r for r in rows if r["feature"] == feature], key=lambda r: -int(r["weight"]))
    return rs[0] if rs else None

# ------------------------------------------------------------------ narrative content
FINDINGS = [
    ("The wallet is the default ask",
     f"Card storage shows up in {BY['Card wallet / card slots']['channels']} of {N_CH} channels and {BY['Card wallet / card slots']['mentions']} mentions, more than any other feature. "
     "People want to leave the separate wallet at home: two or three cards, an ID, a transit pass, some cash. The friction is bulk, cards that block wireless charging, and slots that stretch or let cards fall out."),
    ("Magnets became the platform",
     f"MagSafe / Qi2 magnets ({BY['MagSafe / Qi2 magnets']['mentions']} mentions) are now the thing every other accessory snaps onto: wallets, grips, stands, batteries, mounts. "
     f"They are also the most complained-about feature ({BY['MagSafe / Qi2 magnets']['complaint']} complaints): weak hold, wallets sliding off in pockets, rugged cases that weaken the pull. Android users ask for the same magnets; an Android Authority poll found 60.8% had paired a MagSafe-compatible case with an Android phone."),
    ("Hands-free carry is the fastest-rising want",
     f"Crossbody straps and lanyards ({BY['Crossbody strap / lanyard']['mentions']} mentions) have the highest share of outright 'want' signals among the big features. "
     "Fashion press, TikTok and Japanese and Chinese markets all treat the strap as an accessory in its own right. Alibaba reports phone lanyard buyers up about 40% year over year. The main complaint is anchor points that tear or snap."),
    ("A stand that does not break",
     f"Kickstands reach {BY['Kickstand / built-in stand']['channels']} of {N_CH} channels. People want both portrait and landscape, a flush fold, and compatibility with MagSafe. "
     "The repeated complaint is flimsy plastic that snaps within weeks. Combos win: the ESR Geo Wallet (MagSafe wallet + kickstand + Find My) raised $1.84M on Kickstarter."),
    ("Self-expression is its own market",
     f"Charms and beaded straps ({BY['Charms & beaded straps']['mentions']} mentions, about two-thirds of them 'want'), mirrors, lip-gloss holders, photo and pressed-flower inserts make up a decoration layer. It is driven by Etsy, Pinterest, TikTok, Japan and Korea, and it barely appears in tech forums."),
    ("Tech add-ons are mostly ideas, not demand",
     "E-ink back screens, keyboards, game triggers, rear selfie displays and microSD slots get press and crowdfunding, but most of their mentions are concepts rather than user requests. "
     "popSLATE raised over $1M and later shut down. The Clicks keyboard case is praised as fun and criticised as bulky."),
]

REGIONS = [
    ("Japan", "Notebook-style flip cases (手帳型) with a card pocket, IC/Suica transit-card compatibility and interference-blocking sheets, strap rings and charms, deco-den decoration."),
    ("Korea", "Griptok foldable grips, often custom-printed with idol photos; magnetic mirror toks with stands; clear cases used as photocard display frames."),
    ("China", "'Double-stand' cases, thin elegant lanyard cords that do not block charging, and a 'hang-anything' charm culture driven by Xiaohongshu."),
    ("India", "Cheap flip covers with three card slots and a cash pouch, used to carry the bus or metro pass and replace the wallet."),
    ("Europe", "Phone chains worn as necklaces (Handykette), leather crossbody cases with card slots, snap pouches for two cards and cash."),
    ("Southeast Asia", "Crossbody lanyard cases, clear shockproof MagSafe cases, anti-yellowing clear cases."),
]
SEGMENTS = [
    ("Healthcare staff", "UV or copper self-sanitizing cases, wipe-clean surfaces, metal belt clips."),
    ("Seniors & memory care", "Side-button guards, a printed medical-ID card slot as dead-battery backup, GPS tracker pockets, an unblocked Emergency button."),
    ("Blind & low-dexterity users", "Tactile raised-button overlays, Braille-input-friendly shapes, finger loops that reduce pinch force, crossbody straps for one-handed use."),
    ("Trades & construction", "Rotating belt holsters and a slim-but-tough body. No case was found that combines a tape measure and flashlight, an open gap."),
    ("Cyclists & motorcyclists", "Twist-lock mounts and vibration dampers that protect camera stabilisation."),
    ("Gamers", "Cooling fans or vented backs, shoulder triggers, controller-style grips."),
    ("Creators & photographers", "Cold-shoe and 1/4-20 tripod mounts, lens mount plates, a two-stage shutter button."),
    ("Travelers", "SIM-eject tool and spare-SIM storage built into the case."),
]
GAPS = [
    "A slim MagSafe wallet with a strong magnet hold that keeps cards beside the charging coil, not over it.",
    "Strap anchors that are rated, metal-reinforced and not adhesive, with a quick release.",
    "A kickstand with a metal hinge that works in both orientations without breaking the magnet ring.",
    "One modular magnetic back (wallet, stand, grip, battery, AirTag) instead of stacking separate accessories.",
    "A tradesperson case with a tape measure, light and belt clip. The niche-community worker searched for one and found none.",
    "Android cases with properly aligned Qi2 rings, now that Galaxy S26 still lacks built-in magnets.",
]

KEY_STATS = [
    ("79%", "of US smartphone owners use a case", "Statista, 2017"),
    ("23%", "of people without a case blame bulk", "Statista, 2017"),
    ("60.8%", "of Android readers paired a MagSafe-compatible case", "Android Authority poll, 2024"),
    ("+24%", "year-over-year growth in wallet-case share (~8.9% of sales)", "Alibaba sales analysis, 2025"),
    ("+40%", "year-over-year rise in phone lanyard buyers", "Alibaba seller blog, 2026"),
    ("$27.5B", "global protective-cover market, 8.7% CAGR", "Grand View Research, 2025"),
]

# ------------------------------------------------------------------ HTML pieces
def bars_top(n=25):
    mx = S[0]["mentions"]
    out = []
    for i, s in enumerate(S[:n], 1):
        dots = "".join(f'<i class="{"on" if k < s["channels"] else ""}"></i>' for k in range(N_CH))
        tip = f'{s["feature"]}: {s["mentions"]} mentions, {s["channels"]} of {N_CH} channels, {s["want"]} want / {s["praise"]} praise / {s["complaint"]} complaint / {s["idea"]} idea'
        out.append(f'''<li title="{E(tip)}"><span class="rk">{i}</span><span class="nm">{E(s["feature"])}</span>
<span class="track"><span class="bar" style="width:{100*s["mentions"]/mx:.1f}%"></span></span>
<span class="val">{s["mentions"]}</span><span class="dots" aria-label="{s["channels"]} of {N_CH} channels">{dots}</span><span class="chn">{s["channels"]}/{N_CH}</span></li>''')
    return "\n".join(out)

def signal_rows(n=14):
    out = []
    for s in S[:n]:
        segs = ""
        for k in ("want", "praise", "complaint", "idea"):
            if s[k]:
                pct = 100 * s[k] / s["mentions"]
                segs += f'<span class="sg {k}" style="width:{pct:.1f}%" title="{E(s["feature"])}: {k} {s[k]} ({pct:.0f}%)"></span>'
        out.append(f'<li><span class="nm">{E(s["feature"])}</span><span class="stack">{segs}</span></li>')
    return "\n".join(out)

def complaint_rows():
    cs = sorted([s for s in S if s["complaint"] >= 6], key=lambda s: -s["complaint"])[:12]
    mx = cs[0]["complaint"]
    return "\n".join(f'<li title="{E(s["feature"])}: {s["complaint"]} complaints of {s["mentions"]} mentions"><span class="nm">{E(s["feature"])}</span>'
                     f'<span class="track"><span class="bar warn" style="width:{100*s["complaint"]/mx:.1f}%"></span></span>'
                     f'<span class="val">{s["complaint"]}</span><span class="chn">{100*s["complaint"]/s["mentions"]:.0f}%</span></li>' for s in cs)

def pains():
    c = collections.Counter()
    norm = {"weak magnets through case": "weak magnets", "bulk; won't fit mounts": "bulk", "bulk; adds heat": "bulk",
            "thin plastic breaks": "breaks", "attachment breaks": "breaks", "wallet falls off": "weak magnets", "slides in car mount": "weak magnets",
            "blocks magnets": "blocks wireless charging", "must remove cards to charge": "blocks wireless charging", "adds heat": "adds heat"}
    for r in rows:
        if r["pain"]:
            c[norm.get(r["pain"], r["pain"])] += 1
    return c.most_common(8)

def heatmap(n=16):
    chs = sorted(set(r["channel"] for r in rows))
    cnt = collections.Counter((r["feature"], r["channel"]) for r in rows)
    mx = max(cnt.values())
    head = "".join(f'<th scope="col"><span>{E(c)}</span></th>' for c in chs)
    body = []
    for s in S[:n]:
        tds = ""
        for c in chs:
            v = cnt.get((s["feature"], c), 0)
            a = 0 if not v else 12 + 88 * (v / mx) ** .7
            tds += f'<td style="--a:{a:.0f}%" class="{"hi" if v >= 10 else ""}" title="{E(s["feature"])} × {E(c)}: {v}">{v or ""}</td>'
        body.append(f'<tr><th scope="row">{E(s["feature"])}</th>{tds}</tr>')
    return f'<table class="heat"><thead><tr><th></th>{head}</tr></thead><tbody>{"".join(body)}</tbody></table>'

def tail_strip():
    mx = S[0]["mentions"]; rs = {s["feature"] for s in rare}
    return "".join(f'<span class="tb {"head" if i < 10 else ("uniq" if s["feature"] in rs else "")}" style="height:{max(2, 100*s["mentions"]/mx):.1f}%" title="{E(s["feature"])}: {s["mentions"]}"></span>' for i, s in enumerate(S))

def category_rows():
    cc = collections.Counter(r["category"] for r in rows); mx = max(cc.values())
    return "\n".join(f'<li><span class="nm">{CAT[c]}</span><span class="track"><span class="bar alt" style="width:{100*v/mx:.1f}%"></span></span><span class="val">{v}</span><span class="chn">{100*v/len(rows):.0f}%</span></li>'
                     for c, v in cc.most_common())

def unique_cards():
    order = sorted(rare, key=lambda s: (CAT[s["category"]], -s["mentions"]))
    out, cur = [], None
    for s in order:
        r = ex(s["feature"])
        if CAT[s["category"]] != cur:
            if cur: out.append("</div>")
            cur = CAT[s["category"]]; out.append(f'<h4 class="ucat">{E(cur)}</h4><div class="ugrid">')
        host = r["source_url"].split("/")[2].replace("www.", "") if r["source_url"].startswith("http") else "source"
        out.append(f'''<article class="uc"><div class="uh"><h5>{E(s["feature"])}</h5><span class="pill">{s["mentions"]}×</span></div>
<p>{E(r["evidence"])}</p><a href="{E(r["source_url"])}" target="_blank" rel="noopener">{E(host)}</a></article>''')
    out.append("</div>")
    return "\n".join(out)

def twists():
    picks = ["wallet card swings out as kickstand", "built-in lens cover that folds into stand", "belt holster doubling as kickstand",
             "IC card interference-blocking sheet", "transparent case as photocard display frame", "charm attached via charging port or mute-switch opening",
             "SIM ejector built into zipper pull", "printed medical ID card slot as dead-battery backup", "Magnetic MagSafe voice recorder card",
             "refillable perfume reservoir inside case", "Multi-tool stored in PopTop (PopGrip SOG)", "memento / trinket-filled case (Memor)"]
    have = {r["raw_feature"].lower(): r for r in rows}
    out = []
    for p in picks:
        r = have.get(p.lower())
        if r: out.append(f'<li><b>{E(r["raw_feature"][0].upper() + r["raw_feature"][1:])}</b> <span class="muted">({E(r["feature"])})</span></li>')
    return "\n".join(out)

# ------------------------------------------------------------------ HTML page
pain_html = "".join(f'<li><span>{E(p)}</span><b>{n}</b></li>' for p, n in pains())
stat_html = "".join(f'<div class="stat"><b>{v}</b><span>{E(t)}</span><small>{E(src)}</small></div>' for v, t, src in KEY_STATS)
find_html = "".join(f'<article class="find"><h3>{E(h)}</h3><p>{E(p)}</p></article>' for h, p in FINDINGS)
reg_html = "".join(f'<li><b>{E(a)}</b><span>{E(b)}</span></li>' for a, b in REGIONS)
seg_html = "".join(f'<li><b>{E(a)}</b><span>{E(b)}</span></li>' for a, b in SEGMENTS)
gap_html = "".join(f'<li>{E(g)}</li>' for g in GAPS)
src_c = collections.Counter(r["channel"] for r in rows)
src_html = "".join(f'<li><span>{E(c)}</span><b>{n}</b></li>' for c, n in src_c.most_common())

W = BY["Card wallet / card slots"]; M = BY["MagSafe / Qi2 magnets"]; L = BY["Crossbody strap / lanyard"]; K = BY["Kickstand / built-in stand"]; G = BY["Grip ring / PopSocket-style grip"]

page = f'''<title>Case Feature Demand</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;600&display=swap">
<style>
/* Layout: single reading column (~72rem) — hero with a case-back diagram, then sections of chart + prose. */
:root {{
  --bg:#f6f7f9; --surface:#ffffff; --ink:#14171c; --ink2:#5b6370; --line:#e3e6eb; --track:#eceff3;
  --accent:#257de0; --accent-soft:#cce3fd; --praise:#00b894; --warn:#f47230; --idea:#f2a600; --uniq:#6a4ce2;
  --case:#dfe4ea; --case-edge:#9aa4b2;
  --display:"Bricolage Grotesque", "Inter", system-ui, sans-serif; --body:"Inter", system-ui, -apple-system, sans-serif; --mono:"JetBrains Mono", ui-monospace, Menlo, monospace;
}}
@media (prefers-color-scheme: dark) {{ :root:not([data-theme="light"]) {{
  --bg:#111418; --surface:#191d23; --ink:#eef1f5; --ink2:#9aa3b0; --line:#2a3039; --track:#232931;
  --accent:#338ced; --accent-soft:#1b3a5e; --praise:#00a888; --warn:#e76624; --idea:#d28e05; --uniq:#9887ef;
  --case:#262c35; --case-edge:#5d6776; color-scheme:dark }} }}
:root[data-theme="dark"] {{
  --bg:#111418; --surface:#191d23; --ink:#eef1f5; --ink2:#9aa3b0; --line:#2a3039; --track:#232931;
  --accent:#338ced; --accent-soft:#1b3a5e; --praise:#00a888; --warn:#e76624; --idea:#d28e05; --uniq:#9887ef;
  --case:#262c35; --case-edge:#5d6776; color-scheme:dark }}
* {{ box-sizing:border-box }}
body {{ background:var(--bg); color:var(--ink); font-family:var(--body); font-size:15px; line-height:1.55;
  padding-left:max(16px, env(safe-area-inset-left, 0px)); padding-right:max(16px, env(safe-area-inset-right, 0px)); padding-block:0 4rem }}
.wrap {{ max-width:72rem; margin:0 auto }}
h1,h2,h3,h4,h5 {{ font-family:var(--display); text-wrap:balance; margin:0; letter-spacing:-.01em }}
h1 {{ font-size:clamp(2rem, 5vw, 3.4rem); font-weight:800; line-height:1.05 }}
h2 {{ font-size:clamp(1.4rem, 3vw, 1.9rem); font-weight:800 }}
h3 {{ font-size:1.08rem; font-weight:600 }}
p {{ margin:0; max-width:68ch }}
a {{ color:var(--accent) }}
a:focus-visible, li:focus-visible {{ outline:2px solid var(--accent); outline-offset:2px }}
.eyebrow {{ font-family:var(--mono); font-size:.72rem; letter-spacing:.12em; text-transform:uppercase; color:var(--ink2) }}
.muted {{ color:var(--ink2) }}
section {{ display:grid; gap:1.1rem; padding-block:2.6rem; border-top:1px solid var(--line) }}
.lede {{ font-size:1.05rem; color:var(--ink2) }}
/* hero */
.hero {{ display:grid; grid-template-columns:minmax(0,1.25fr) minmax(0,.9fr); gap:2rem; align-items:center; padding-block:2.6rem 2rem }}
.hero .txt {{ display:grid; gap:1rem; min-width:0 }}
.meta {{ display:flex; flex-wrap:wrap; gap:.4rem 1.2rem; font-family:var(--mono); font-size:.8rem; color:var(--ink2) }}
.meta b {{ color:var(--ink); font-weight:600 }}
.casefig {{ width:100%; max-width:360px; justify-self:center }}
.casefig text {{ font-family:var(--mono); font-size:10.5px; fill:var(--ink) }}
.casefig .n {{ font-weight:600; fill:var(--accent) }}
/* stat tiles */
.stats {{ display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:.75rem }}
.stat {{ background:var(--surface); border:1px solid var(--line); border-radius:10px; padding:.9rem 1rem; display:grid; gap:.2rem; align-content:start }}
.stat b {{ font-family:var(--display); font-size:1.7rem; font-weight:800; font-variant-numeric:tabular-nums }}
.stat small {{ font-family:var(--mono); font-size:.68rem; color:var(--ink2) }}
/* findings */
.finds {{ display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:1.4rem 2rem }}
.find {{ display:grid; gap:.35rem; align-content:start; min-width:0 }}
/* bar lists */
.bars {{ list-style:none; margin:0; padding:0; display:grid; gap:.42rem }}
.bars li {{ display:grid; grid-template-columns:1.6rem minmax(9rem, 15rem) minmax(0,1fr) 2.6rem auto 2.6rem; align-items:center; gap:.6rem; font-variant-numeric:tabular-nums }}
.bars.simple li {{ grid-template-columns:minmax(9rem, 15rem) minmax(0,1fr) 2.6rem 2.8rem }}
.rk {{ font-family:var(--mono); font-size:.72rem; color:var(--ink2); text-align:right }}
.nm {{ font-size:.88rem; min-width:0 }}
.track {{ height:12px; background:var(--track); border-radius:0 4px 4px 0; overflow:hidden }}
.bar {{ display:block; height:100%; background:var(--accent); border-radius:0 4px 4px 0 }}
.bar.warn {{ background:var(--warn) }} .bar.alt {{ background:var(--accent) }}
.val {{ font-family:var(--mono); font-size:.82rem; font-weight:600; text-align:right }}
.chn {{ font-family:var(--mono); font-size:.72rem; color:var(--ink2) }}
.dots {{ display:flex; gap:2px }}
.dots i {{ width:5px; height:10px; border-radius:1px; background:var(--track) }}
.dots i.on {{ background:var(--accent) }}
.legend {{ display:flex; flex-wrap:wrap; gap:.4rem 1.1rem; font-size:.8rem; color:var(--ink2) }}
.legend span::before {{ content:""; display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:.35rem; vertical-align:-1px; background:var(--c) }}
/* stacked signal */
.sig li {{ grid-template-columns:minmax(9rem, 15rem) minmax(0,1fr) }}
.stack {{ display:flex; height:14px; gap:2px }}
.sg {{ display:block; height:100% }} .sg:first-child {{ border-radius:0 }} .sg:last-child {{ border-radius:0 4px 4px 0 }}
.sg.want {{ background:var(--accent) }} .sg.praise {{ background:var(--praise) }} .sg.complaint {{ background:var(--warn) }} .sg.idea {{ background:var(--idea) }}
.two {{ display:grid; grid-template-columns:minmax(0,1.5fr) minmax(0,1fr); gap:2rem; align-items:start }}
.kv {{ list-style:none; margin:0; padding:0; display:grid; gap:.3rem }}
.kv li {{ display:flex; justify-content:space-between; gap:1rem; padding:.35rem 0; border-bottom:1px solid var(--line); font-size:.88rem }}
.kv b {{ font-family:var(--mono); font-variant-numeric:tabular-nums }}
/* heatmap */
.scroll {{ overflow-x:auto; border:1px solid var(--line); border-radius:10px; background:var(--surface) }}
.heat {{ border-collapse:separate; border-spacing:2px; font-size:.75rem; font-variant-numeric:tabular-nums; padding:.4rem }}
.heat thead th {{ height:9.5rem; vertical-align:bottom; padding:0; font-weight:500; color:var(--ink2) }}
.heat thead th span {{ display:inline-block; writing-mode:vertical-rl; transform:rotate(180deg); white-space:nowrap; font-size:.72rem }}
.heat tbody th {{ text-align:right; font-weight:500; white-space:nowrap; padding-right:.5rem }}
.heat td {{ width:2.1rem; min-width:2.1rem; height:1.7rem; text-align:center; font-family:var(--mono); border-radius:3px;
  background:color-mix(in srgb, var(--accent) var(--a), var(--track)) }}
.heat td.hi {{ color:#fff; font-weight:600 }}
/* long tail */
.tail {{ display:flex; align-items:flex-end; gap:2px; height:120px; padding:.5rem; background:var(--surface); border:1px solid var(--line); border-radius:10px }}
.tb {{ flex:1; background:var(--accent-soft); border-radius:2px 2px 0 0; min-width:2px }}
.tb.head {{ background:var(--accent) }} .tb.uniq {{ background:var(--uniq) }}
/* unique */
.ucat {{ font-family:var(--mono); font-size:.74rem; letter-spacing:.1em; text-transform:uppercase; color:var(--uniq); margin-top:.6rem }}
.ugrid {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(250px, 1fr)); gap:.75rem }}
.uc {{ background:var(--surface); border:1px solid var(--line); border-radius:10px; padding:.85rem .95rem; display:grid; gap:.4rem; align-content:start; min-width:0 }}
.uh {{ display:flex; justify-content:space-between; align-items:baseline; gap:.5rem }}
.uc h5 {{ font-size:.95rem; font-weight:600 }}
.uc p {{ font-size:.84rem; color:var(--ink2) }}
.uc a {{ font-family:var(--mono); font-size:.72rem; overflow-wrap:anywhere }}
.pill {{ font-family:var(--mono); font-size:.72rem; padding:.05rem .45rem; border-radius:999px; border:1px solid var(--uniq); color:var(--uniq); white-space:nowrap }}
.list2 {{ list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:.9rem 2rem }}
.list2 li {{ display:grid; gap:.15rem; font-size:.9rem }} .list2 li span {{ color:var(--ink2) }}
.plain {{ margin:0; padding-left:1.2rem; display:grid; gap:.45rem; max-width:75ch }}
.note {{ font-size:.85rem; color:var(--ink2); max-width:75ch }}
@media (max-width: 760px) {{
  .hero, .two {{ grid-template-columns:1fr }}
  .bars li {{ grid-template-columns:1.3rem minmax(0,1fr) 2.4rem; row-gap:.15rem }}
  .bars li .track {{ grid-column:2 / 4; grid-row:2 }} .bars li .dots {{ display:none }} .bars li .chn {{ grid-column:2; grid-row:3; display:none }}
  .bars.simple li {{ grid-template-columns:minmax(0,1fr) 2.4rem 2.6rem }} .bars.simple li .track {{ grid-column:1 / 4; grid-row:2 }} .bars.simple li .chn {{ display:block; grid-row:1; grid-column:3 }}
  .sig li {{ grid-template-columns:1fr; gap:.2rem }}
}}
@media (prefers-reduced-motion: no-preference) {{ .bar, .sg {{ transition:filter .15s }} li:hover .bar, .sg:hover {{ filter:brightness(1.12) }} }}
</style>

<div class="wrap">
<header class="hero">
  <div class="txt">
    <span class="eyebrow">Consumer research · phone case accessories · Dec 2026</span>
    <h1>What people want built into a phone case</h1>
    <p class="lede">Twenty research workers combed public platforms (Reddit, Amazon and retail, YouTube and TikTok, Kickstarter, Etsy, tech forums, Japanese, Korean, Chinese and Indian markets, patents and more) for every accessory people expect a case to carry. The result: {ST["records"]:,} feature mentions from {ST["sources"]:,} sources, grouped into {ST["features"]} feature clusters.</p>
    <div class="meta"><span><b>{ST["records"]:,}</b> mentions</span><span><b>{ST["sources"]:,}</b> source URLs</span><span><b>{ST["queries"]}</b> search queries</span><span><b>{N_CH}</b> channels</span><span><b>{ST["features"]}</b> feature clusters</span></div>
  </div>
  <svg class="casefig" viewBox="0 0 300 330" role="img" aria-label="Back of a phone case labelled with the five most-requested features and their mention counts">
    <rect x="95" y="20" width="130" height="270" rx="26" fill="var(--case)" stroke="var(--case-edge)" stroke-width="2"/>
    <rect x="108" y="33" width="52" height="56" rx="14" fill="var(--surface)" stroke="var(--case-edge)" stroke-width="1.5"/>
    <circle cx="122" cy="48" r="8" fill="var(--case-edge)"/><circle cx="145" cy="48" r="8" fill="var(--case-edge)"/><circle cx="122" cy="73" r="8" fill="var(--case-edge)"/>
    <circle cx="160" cy="150" r="38" fill="none" stroke="var(--accent)" stroke-width="5"/>
    <rect x="125" y="205" width="70" height="44" rx="5" fill="var(--surface)" stroke="var(--ink2)" stroke-width="1.5"/>
    <line x1="132" y1="217" x2="188" y2="217" stroke="var(--ink2)" stroke-width="1.5"/>
    <path d="M118 118 L118 262" stroke="var(--ink2)" stroke-width="3" stroke-linecap="round"/>
    <circle cx="210" cy="276" r="5" fill="none" stroke="var(--ink2)" stroke-width="2"/>
    <circle cx="160" cy="150" r="13" fill="var(--surface)" stroke="var(--ink2)" stroke-width="1.5"/>
    <g stroke="var(--line)" stroke-width="1"><line x1="198" y1="150" x2="236" y2="128"/><line x1="195" y1="230" x2="236" y2="226"/><line x1="214" y1="281" x2="236" y2="304"/><line x1="118" y1="190" x2="82" y2="190"/><line x1="147" y1="150" x2="82" y2="110"/></g>
    <text x="238" y="122">Magnets</text><text class="n" x="238" y="136">{M["mentions"]}</text>
    <text x="238" y="221">Card slot</text><text class="n" x="238" y="235">{W["mentions"]}</text>
    <text x="238" y="300">Strap</text><text class="n" x="238" y="314">{L["mentions"]}</text>
    <text x="80" y="186" text-anchor="end">Kickstand</text><text class="n" x="80" y="200" text-anchor="end">{K["mentions"]}</text>
    <text x="80" y="106" text-anchor="end">Grip</text><text class="n" x="80" y="120" text-anchor="end">{G["mentions"]}</text>
  </svg>
</header>

<section><span class="eyebrow">Headline numbers from surveys and market data</span><div class="stats">{stat_html}</div></section>

<section>
  <span class="eyebrow">Key findings</span><h2>Six things the data says</h2>
  <div class="finds">{find_html}</div>
</section>

<section>
  <span class="eyebrow">Most repeated</span><h2>Top 25 features by mentions</h2>
  <p class="note">A mention is one source talking about one feature. The blocks on the right show how many of the {N_CH} channels raised the feature: breadth across channels is the steadier signal, because each worker searched its own topic. Hover a row for the want / praise / complaint split.</p>
  <ol class="bars">{bars_top()}</ol>
</section>

<section>
  <span class="eyebrow">Consensus map</span><h2>Where each top feature shows up</h2>
  <p class="note">Mentions per channel for the 16 most-repeated features. Card wallets, kickstands and magnets appear almost everywhere. Charms cluster in fashion and Asian markets, sanitizing in health communities, e-ink screens in Product Hunt and crowdfunding.</p>
  <div class="scroll">{heatmap()}</div>
</section>

<section>
  <span class="eyebrow">Sentiment</span><h2>What people say about the top features</h2>
  <div class="legend"><span style="--c:var(--accent)">Want</span><span style="--c:var(--praise)">Praise</span><span style="--c:var(--warn)">Complaint</span><span style="--c:var(--idea)">Idea / concept</span></div>
  <ul class="bars sig">{signal_rows()}</ul>
  <p class="note">Charms, straps and personalisation are mostly 'want'. E-ink screens and UV sanitizers are mostly 'idea', so they get press but few people ask for them. Magnets and built-in screen protectors draw the highest share of complaints.</p>
</section>

<section>
  <span class="eyebrow">Friction</span><h2>Most complained-about features</h2>
  <div class="two">
    <div><ul class="bars simple">{complaint_rows()}</ul><p class="note" style="margin-top:.6rem">Bar = complaint mentions; right column = complaints as a share of that feature's mentions.</p></div>
    <div><h3 style="margin-bottom:.4rem">Top pain tags (complaint threads)</h3><ul class="kv">{pain_html}</ul></div>
  </div>
</section>

<section>
  <span class="eyebrow">Shape of demand</span><h2>A few dominant features, a long tail of one-off ideas</h2>
  <div class="tail" role="img" aria-label="All {ST['features']} feature clusters ranked by mentions">{tail_strip()}</div>
  <div class="legend"><span style="--c:var(--accent)">Top 10: {top10_share:.0%} of all mentions</span><span style="--c:var(--accent-soft)">Middle</span><span style="--c:var(--uniq)">{len(rare)} unique clusters (≤4 mentions or only one channel)</span></div>
  <h3 style="margin-top:.8rem">Mentions by accessory category</h3>
  <ul class="bars simple">{category_rows()}</ul>
</section>

<section>
  <span class="eyebrow">Most unique</span><h2>The rare and unusual ideas</h2>
  <p class="note">Clusters with four or fewer mentions, or found in only one channel. Most are crowdfunded products, patents or one-off requests from a specific group. Each card shows the strongest piece of evidence and its source.</p>
  {unique_cards()}
  <h3 style="margin-top:1.2rem">Unusual twists inside common features</h3>
  <ul class="plain">{twists()}</ul>
</section>

<section>
  <span class="eyebrow">Around the world</span><h2>Regional differences</h2>
  <ul class="list2">{reg_html}</ul>
</section>

<section>
  <span class="eyebrow">Specific users</span><h2>Niche needs by user group</h2>
  <ul class="list2">{seg_html}</ul>
</section>

<section>
  <span class="eyebrow">Opportunities</span><h2>Gaps the research points to</h2>
  <ul class="plain">{gap_html}</ul>
</section>

<section>
  <span class="eyebrow">Method & limits</span><h2>How this was gathered</h2>
  <div class="two">
    <div style="display:grid;gap:.8rem">
      <p class="note">Twenty worker agents (9 Sonnet, 11 Haiku) each covered one platform or angle and logged every feature they found as a record: feature, platform, source URL, a short paraphrase, a signal (want, praise, complaint, idea) and a 1–5 weight. A rule-based normaliser then merged {len(set(r["raw_feature"].lower() for r in rows))} distinct raw feature names into {ST["features"]} clusters; {ST["excluded"]} records that were general observations rather than features were set aside.</p>
      <p class="note"><b>Limits.</b> This session's network blocked direct scraping of Reddit, Amazon, TikTok and most sites, and Agent-Reach was not installed. Workers therefore worked from web-search results and snippets, not full pages. Reddit opinion is mostly second-hand, via articles that quote Reddit threads. Some workers flagged source URLs as best-match rather than verified. Mention counts measure how often a feature comes up in public content, not market share. Workers with a dedicated topic (materials, Etsy, patents) raise their own topic's counts, so read volume together with channel breadth.</p>
    </div>
    <div><h3 style="margin-bottom:.4rem">Mentions by channel</h3><ul class="kv">{src_html}</ul></div>
  </div>
</section>
</div>
'''
open(os.path.join(ROOT, "report.html"), "w").write(page)

# ------------------------------------------------------------------ Markdown report
md = [f"# What people want built into a phone case\n",
      f"_Consumer research across {N_CH} public channels · {ST['records']:,} feature mentions · {ST['sources']:,} source URLs · {ST['queries']} search queries · {ST['features']} feature clusters · Dec 2026_\n",
      "Data: [`data/feature_summary.csv`](data/feature_summary.csv), [`data/records_normalized.csv`](data/records_normalized.csv); raw worker output in [`raw/`](raw/); pipeline in [`analysis/`](analysis/).\n",
      "## Headline numbers\n", "| Figure | What it means | Source |", "|---|---|---|"]
md += [f"| **{v}** | {t} | {s} |" for v, t, s in KEY_STATS]
md += ["", "## Key findings\n"] + [f"**{h}.** {p}\n" for h, p in FINDINGS]
md += ["## Most repeated features\n", "![Top features](charts/01_top_features.png)\n",
       "| # | Feature | Mentions | Channels (of %d) | Want | Praise | Complaint | Idea |" % N_CH, "|---|---|---|---|---|---|---|---|"]
md += [f"| {i} | {s['feature']} | {s['mentions']} | {s['channels']} | {s['want']} | {s['praise']} | {s['complaint']} | {s['idea']} |" for i, s in enumerate(S[:25], 1)]
md += ["", "![Channel heatmap](charts/02_channel_heatmap.png)\n", "![Breadth vs volume](charts/08_breadth_vs_volume.png)\n",
       "## Sentiment and complaints\n", "![Signal mix](charts/04_signal_mix.png)\n", "![Complaints](charts/05_complaints.png)\n",
       "Top pain tags: " + ", ".join(f"{p} ({n})" for p, n in pains()) + ".\n",
       "## The long tail and the most unique ideas\n", f"The top 10 clusters account for {top10_share:.0%} of all mentions. {len(rare)} clusters have four or fewer mentions or appear in only one channel.\n",
       "![Long tail](charts/06_long_tail.png)\n", "![Unique ideas](charts/07_unique_ideas.png)\n",
       "| Unique idea | Mentions | Category | Example evidence | Source |", "|---|---|---|---|---|"]
for s in sorted(rare, key=lambda s: (CAT[s["category"]], -s["mentions"])):
    r = ex(s["feature"])
    md.append(f"| {s['feature']} | {s['mentions']} | {CAT[s['category']]} | {r['evidence'].replace('|', '/')} | [link]({r['source_url']}) |")
md += ["", "![Categories](charts/03_category_share.png)\n", "## Regional differences\n", "![Regions](charts/09_regions.png)\n"]
md += [f"- **{a}:** {b}" for a, b in REGIONS]
md += ["", "## Niche user groups\n", "![Segments](charts/10_segments.png)\n"] + [f"- **{a}:** {b}" for a, b in SEGMENTS]
md += ["", "## Gaps and opportunities\n"] + [f"- {g}" for g in GAPS]
md += ["", "## Market and survey statistics (as reported in search snippets)\n", "| Metric | Value | Year | Source |", "|---|---|---|---|"]
md += [f"| {x.get('metric','')} | {x.get('value','')} | {x.get('year','')} | [link]({x.get('source_url','')}) |" for x in stats_raw]
md += ["", "## Method and limits\n",
       f"Twenty worker agents (9 Sonnet, 11 Haiku) each covered one platform or angle and recorded every feature they found (feature, platform, source URL, paraphrased evidence, signal, 1–5 weight). `analysis/normalize.py` merges free-form feature names into {ST['features']} clusters; `analysis/aggregate.py` computes counts and charts; `analysis/build_report.py` writes this report and `report.html`. {ST['excluded']} records that were general observations rather than features were set aside.\n",
       "**Limits.** This session's network blocked direct scraping of Reddit, Amazon, TikTok and most sites, and the Agent-Reach toolkit was not installed, so workers relied on web-search results and snippets rather than full pages. Reddit opinion is mostly second-hand (articles quoting Reddit). Some source URLs were flagged by workers as best-match rather than verified. Mention counts measure how often a feature comes up in public content, not market share; topic-focused workers raise their own topic's counts, so read volume together with channel breadth.\n",
       "| Channel | Mentions |", "|---|---|"] + [f"| {c} | {n} |" for c, n in src_c.most_common()]
open(os.path.join(ROOT, "REPORT.md"), "w").write("\n".join(md) + "\n")
print("ok", len(page) // 1024, "KB")
