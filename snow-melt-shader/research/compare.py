#!/usr/bin/env python3
"""Score a snow-badge render against the reference photo.

    python3 compare.py render.png out.png [--ref ref.png] [--ref2 ref2.png]
                       [--blur S] [--align] [--json out.json] [--regions-only]

render.png must be framed like ref.png (1272x1165; any other size is resampled
to it with a warning). Everything is measured on gamma-encoded luma (0-255,
Rec.709 weights), which is what the eye and the client compare.

Prints  1. framing check: silhouette IoU, offset
        2. tone per region: mean / p5 / p50 / p95, render minus ref
        3. contrast ratio render/ref per octave band per region (1.00 = match)
        4. fine-grain check against the sharper ref2 (render resampled into its framing)
        5. skewness per band, bright specks per 1000 px, dark pits per 1000 px
        6. chroma as (R-G, B-G) by luma level
        7. one overall score per group and a ranked to-do list
Writes  out.png        full pair, low-pass difference map, crops ref|render
        out_crops.png  the same crops at 2x (look at this one for grain)

Bands are differences of Gaussians G(s)-G(2s); a band responds most strongly at
wavelength 6.5*s px. 1 px = 0.001 badge widths (the badge is ~1000 px across).
Filters are normalised by the object mask, so the silhouette does not leak in.
"""
import argparse, json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

REFDIR = os.environ.get('SNOW_REF_DIR', '/tmp/claude-0/s/359975482261/scratchpad/ref')
SIZE = (1272, 1165)
# ref2 (x,y) -> ref (X,Y): X = A*x - B*y + TX, Y = B*x + A*y + TY  (fitted, corr 0.9999)
REG = (1.19279, 0.00011, -28.833, -130.761)

# Polygons in reference pixels. A leading '-' key inside a region is a hole.
R_OUT = [(470,240),(560,226),(740,212),(785,240),(793,330),(780,385),(735,432),(700,448),(733,475),
         (742,560),(748,618),(672,645),(642,628),(640,545),(625,512),(530,512),(508,645),(394,650),(412,545),(440,380)]
R_HOLE = [(556,320),(672,314),(692,345),(672,392),(545,418)]
REGIONS = {
 # flat-ish recessed field
 'field_left':   [[(222,300),(420,300),(392,500),(368,560),(368,640),(232,640),(222,520)]],
 'field_right':  [[(828,250),(1022,300),(1040,540),(1005,575),(885,575),(850,470),(790,455),(826,380)]],
 'field_lower':  [[(400,725),(520,690),(610,690),(690,760),(655,880),(560,915),(400,900)]],
 'field_crust':  [[(232,690),(350,715),(500,850),(400,890),(270,870),(238,800)]],
 'field_top':    [[(430,182),(700,165),(740,190),(560,208),(462,222),(430,240)]],
 # raised letterforms
 'R_top':        [R_OUT, R_HOLE],
 'R_counter':    [[(572,350),(672,346),(665,375),(566,398)]],
 'star_face':    [[(822,650),(858,668),(905,668),(868,712),(872,762),(815,745),(757,770),(758,712),(735,680),(790,672)]],
 'star_ridge':   [[(815,500),(840,500),(855,560),(840,575),(818,545),(785,640),(770,640)],
                  ],
 # rim crest, four sides (highlight band)
 'rim_top':      [[(330,92),(560,62),(900,42),(980,78),(960,92),(800,84),(560,108),(340,132)]],
 'rim_left':     [[(135,300),(178,300),(192,480),(205,700),(225,860),(195,880),(168,700),(148,480)]],
 'rim_right':    [[(1050,240),(1078,260),(1092,480),(1118,700),(1108,820),(1078,830),(1082,700),(1062,480)]],
 'rim_bottom':   [[(300,955),(420,965),(560,965),(700,945),(900,925),(990,905),(980,945),(850,975),(620,1005),(420,1012),(310,990)]],
 'wall_bottom':  [[(290,1022),(350,1040),(480,1042),(620,1030),(820,1008),(960,985),(955,1008),(700,1035),(460,1062),(350,1062)]],
 # deepest shadows
 'sh_top_rim':   [[(300,152),(385,142),(410,150),(300,185),(235,235),(215,225),(250,180)]],
 'sh_topright':  [[(880,108),(960,122),(1010,175),(1020,215),(1003,215),(965,155),(885,128)]],
 'sh_R_foot':    [[(395,672),(500,664),(505,682),(470,697),(400,700)]],
 'sh_R_notch':   [[(536,524),(628,524),(630,548),(534,552)]],
 'sh_counter':   [[(572,334),(662,328),(672,342),(570,350)]],
 'sh_star':      [[(782,822),(815,812),(850,832),(872,850),(820,840),(775,842)]],
}
GROUPS = {'field': ['field_left','field_right','field_lower','field_crust','field_top'],
          'relief': ['R_top','star_face','star_ridge'],
          'rim': ['rim_top','rim_left','rim_right','rim_bottom','wall_bottom'],
          'shadow': ['sh_top_rim','sh_topright','sh_R_foot','sh_R_notch','sh_counter','sh_star','R_counter']}
SIG = [0.5, 1, 2, 4, 8, 16, 32]           # band k = G(SIG[k]) - G(2*SIG[k])
CROPS = [('field+R edge',360,230),('crust, lower left',225,660),('R foot shadow',365,560),
         ('bottom rim',420,880),('top rim',470,20),('star',700,600),('left rim',105,420),('right field',830,190)]
CW = 220                                   # crop width in ref px


def luma(a): return a @ np.array([.2126, .7152, .0722])

def load(p, warn=True):
    im = Image.open(p).convert('RGB')
    if im.size != SIZE and warn:
        print(f'! {os.path.basename(p)} is {im.size}, resampled to {SIZE}')
        im = im.resize(SIZE, Image.LANCZOS)
    return np.asarray(im).astype(np.float32)

def objmask(L, thr=30):
    m = ndi.binary_opening(ndi.gaussian_filter(L, 1.0) > thr, iterations=2)
    m = ndi.binary_fill_holes(m)
    l, n = ndi.label(m)
    if not n: return m
    return l == 1 + np.argmax(ndi.sum(m, l, range(1, n + 1)))

def poly(rings, shape, tf=None):
    im = Image.new('L', (shape[1], shape[0]), 0); d = ImageDraw.Draw(im)
    for i, r in enumerate(rings):
        if tf: r = [tf(*p) for p in r]
        d.polygon(r, fill=0 if i else 255)
    return np.asarray(im) > 0

def gauss(L, m, s):
    w = ndi.gaussian_filter(m.astype(np.float32), s)
    return ndi.gaussian_filter(L * m, s) / np.maximum(w, 1e-3)

def bands(L, m):
    g = [gauss(L, m, s) for s in SIG + [2 * SIG[-1]]]
    return [g[i] - g[i + 1] for i in range(len(SIG))], g

def skew(v):
    v = v - v.mean(); s = v.std()
    return float((v ** 3).mean() / (s ** 3 + 1e-9))

def specks(L, m, g3, k):
    """local maxima (k>0) / minima (k<0) of the 1-px-smoothed image standing > |k| luma off the sigma-6 mean"""
    d = gauss(L, m, .7) - g3
    if k < 0: d = -d
    return (d > abs(k)) & (d == ndi.maximum_filter(d, 5)) & m

def measure(rgb, m=None):
    L = luma(rgb); m = objmask(L) if m is None else m
    b, g = bands(L, m); g6 = gauss(L, m, 6)
    return dict(rgb=rgb, L=L, m=m, b=b, g=g, hi=specks(L, m, g6, 14), lo=specks(L, m, g6, -14))

def offset(a, b):
    A = np.fft.rfft2(a - a.mean()); B = np.fft.rfft2(b - b.mean())
    c = np.fft.irfft2(A * np.conj(B) / (np.abs(A * np.conj(B)) ** .5 + 1e-6), a.shape)
    y, x = np.unravel_index(np.argmax(c), c.shape)
    return (x + a.shape[1] // 2) % a.shape[1] - a.shape[1] // 2, (y + a.shape[0] // 2) % a.shape[0] - a.shape[0] // 2

def to_ref2(L, shape):
    a, b, tx, ty = REG
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    # area prefilter for the 0.84x downscale is negligible (sigma .3)
    return ndi.map_coordinates(ndi.gaussian_filter(L, .3), [b * xx + a * yy + ty, a * xx - b * yy + tx], order=3, mode='constant')

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('render'); ap.add_argument('out')
    ap.add_argument('--ref', default=os.path.join(REFDIR, 'ref.png')); ap.add_argument('--ref2', default=os.path.join(REFDIR, 'ref2.png'))
    ap.add_argument('--blur', type=float, default=0.8, help='gaussian (px) applied to the render for the ref.png comparison only; '
                    'ref.png is a soft upscale, a sharp render needs ~0.8. Use 0 to switch off')
    ap.add_argument('--align', action='store_true', help='shift the render by the detected offset first')
    ap.add_argument('--json')
    a = ap.parse_args()
    ref = load(a.ref); ren0 = load(a.render)
    Lr = luma(ref); Lx = luma(ren0); mr, mx = objmask(Lr), objmask(Lx)
    if not mx.any(): sys.exit('render is black')
    dx, dy = offset(ndi.gaussian_filter(Lx, 6), ndi.gaussian_filter(Lr, 6))
    iou = (mr & mx).sum() / (mr | mx).sum()
    print(f'FRAMING  silhouette IoU {iou:.3f} (aim >0.97)   render is offset by dx={dx:+d} dy={dy:+d} px')
    if a.align and (dx or dy):
        ren0 = np.roll(ren0, (-dy, -dx), (0, 1)); mx = np.roll(mx, (-dy, -dx), (0, 1))
        iou = (mr & mx).sum() / (mr | mx).sum(); print(f'         shifted to align, IoU now {iou:.3f}')
    ren = ndi.gaussian_filter(ren0, (a.blur, a.blur, 0)) if a.blur else ren0
    R, X = measure(ref), measure(ren)
    both = ndi.binary_erosion(R['m'] & X['m'], iterations=3)
    rows, out = [], {}
    P = lambda v: np.percentile(v, [5, 50, 95])
    lowr, lowx = R['g'][4], X['g'][4]
    lowc = np.corrcoef(lowr[both], lowx[both])[0, 1]; lowd = float(np.sqrt(((lowx - lowr)[both] ** 2).mean()))
    print(f'RELIEF   low-pass (s=8px) correlation {lowc:.3f} (aim >0.9), rms difference {lowd:.1f} luma')
    print('\nTONE (0-255)    ref: mean  p5 p50 p95 |render: mean  p5 p50 p95 | dmean')
    masks = {k: poly(v, Lr.shape) & both for k, v in REGIONS.items()}; masks['ALL'] = both
    for k, m in masks.items():
        if m.sum() < 200: print(f'  {k:12s} not covered by the render'); continue
        r, x = R['L'][m], X['L'][m]; pr, px = P(r), P(x); d = x.mean() - r.mean()
        f = ' <<<' if abs(d) > 12 else ' <' if abs(d) > 6 else ''
        print(f'  {k:12s} {r.mean():9.0f} {pr[0]:4.0f}{pr[1]:4.0f}{pr[2]:4.0f} | {x.mean():9.0f} {px[0]:4.0f}{px[1]:4.0f}{px[2]:4.0f}   | {d:+5.0f}{f}')
        out[k] = dict(n=int(m.sum()), mean=[float(r.mean()), float(x.mean())], p_ref=pr.tolist(), p_ren=px.tolist())
    hdr = ''.join(f'{6.5*s:7.0f}' if s >= 1 else f'{6.5*s:7.1f}' for s in SIG)
    print(f'\nCONTRAST RATIO render/ref per band (render blurred {a.blur}px), wavelength in px:\n  {"":12s}{hdr}')
    use = [k for k in masks if k in out]
    for k in use:
        m = masks[k]; cr = [float(b[m].std()) for b in R['b']]; cx = [float(b[m].std()) for b in X['b']]
        out[k].update(c_ref=cr, c_ren=cx, ratio=[x / max(r, 1e-3) for r, x in zip(cr, cx)])
        out[k]['skew_ref'] = [skew(b[m]) for b in R['b'][:5]]; out[k]['skew_ren'] = [skew(b[m]) for b in X['b'][:5]]
        for q in ('hi', 'lo'): out[k][q] = [float(1000 * R[q][m].mean()), float(1000 * X[q][m].mean())]
        print(f'  {k:12s}' + ''.join(f'{v:7.2f}' for v in out[k]['ratio']))
    print('  reference std (luma) for scale:')
    for k in ('field_left', 'R_top', 'rim_bottom', 'ALL'):
        if k in out: print(f'  {k:12s}' + ''.join(f'{v:7.2f}' for v in out[k]['c_ref']))
    # fine grain against ref2
    if os.path.exists(a.ref2):
        r2 = load(a.ref2, False); L2 = luma(r2); sh = L2.shape
        Lx2 = to_ref2(luma(ren0), sh)
        ia, ib, tx, ty = REG; inv = lambda X_, Y_: ((X_ - tx) / ia, (Y_ - ty) / ia)
        ok = np.ones(sh, bool); ok[:75] = 0; ok[818:] = 0; ok[795:, :110] = 0; ok[:, -4:] = 0
        m2 = ndi.binary_erosion(objmask(L2) & objmask(Lx2), iterations=3) & ok
        o2 = np.ones(sh, bool)
        b2, _ = bands(L2, objmask(L2)); bx, _ = bands(Lx2, objmask(Lx2))
        print('\nFINE GRAIN vs ref2 (unblurred render), ratio per band, wavelength in ref2 px (x1.19 = ref px)')
        print(f'  {"":12s}' + ''.join(f'{6.5*s:7.1f}' for s in SIG[:5]) + '    ref2 std: first 5 bands')
        out['ref2'] = {}
        for k, v in REGIONS.items():
            m = poly(v, sh, inv) & m2
            if m.sum() < 800: continue
            cr = [float(b[m].std()) for b in b2[:5]]; cx = [float(b[m].std()) for b in bx[:5]]
            out['ref2'][k] = dict(c_ref=cr, c_ren=cx)
            print(f'  {k:12s}' + ''.join(f'{x/max(r,1e-3):7.2f}' for r, x in zip(cr, cx)) + '    ' + ' '.join(f'{r:4.1f}' for r in cr))
    print('\nSKEWNESS (bands 3/6/13/26/52 px)  and specks, pits per 1000 px')
    for k in use:
        s = out[k]
        print(f'  {k:12s} ref ' + ' '.join(f'{v:+.1f}' for v in s['skew_ref']) + ' | ren ' + ' '.join(f'{v:+.1f}' for v in s['skew_ren'])
              + f"   specks {s['hi'][0]:.1f}->{s['hi'][1]:.1f}  pits {s['lo'][0]:.1f}->{s['lo'][1]:.1f}")
    print('\nCOLOUR by luma level (R-G, B-G)')
    cr_, cx_ = [], []
    for lo in range(30, 256, 25):
        q = []
        for M in (R, X):
            m = both & (M['L'] >= lo) & (M['L'] < lo + 25)
            c = M['rgb'][m].mean(0) if m.sum() > 100 else np.full(3, np.nan); q.append((c[0] - c[1], c[2] - c[1]))
        cr_.append(q[0]); cx_.append(q[1])
        print(f'  L {lo:3d}-{lo+24:3d}  ref {q[0][0]:+5.1f} {q[0][1]:+5.1f}   render {q[1][0]:+5.1f} {q[1][1]:+5.1f}')
    # scores: 0 = identical; tone in luma/10, contrast in octaves (|log2 ratio|)
    print('\nSCORE (0 is identical, <0.3 is hard to tell apart)')
    todo = []; allt, allc = [], []
    for g, ks in GROUPS.items():
        ks = [k for k in ks if k in out]
        if not ks: continue
        t = np.mean([abs(out[k]['mean'][1] - out[k]['mean'][0]) / 10 for k in ks])
        c = np.mean([np.mean(np.abs(np.log2(np.maximum(out[k]['ratio'][1:6], 1e-2)))) for k in ks]); allt.append(t); allc.append(c)
        print(f'  {g:8s} tone {t:.2f}   contrast {c:.2f}')
        for k in ks:
            todo.append((abs(out[k]['mean'][1] - out[k]['mean'][0]) / 10, f"{k}: {'darken' if out[k]['mean'][1] > out[k]['mean'][0] else 'brighten'} by {abs(out[k]['mean'][1]-out[k]['mean'][0]):.0f}"))
            for i in range(1, 6):
                v = out[k]['ratio'][i]; todo.append((abs(np.log2(max(v, 1e-2))), f"{k}: {'reduce' if v > 1 else 'raise'} {6.5*SIG[i]:.0f}px contrast x{1/max(v,1e-2):.2f}"))
    tot = np.mean(allt) + np.mean(allc) + 3 * (1 - lowc) + 3 * (1 - iou); out['score'] = float(tot)
    print(f'  TOTAL    {tot:.2f}   (tone + contrast + 3*(1-relief corr) + 3*(1-IoU))')
    print('  biggest gaps: ' + '; '.join(t for _, t in sorted(todo, reverse=True)[:8]))
    if a.json: json.dump(out, open(a.json, 'w'), indent=1)
    write_png(ref, ren, ren0, lowx - lowr, both, a.out)

def label(im, t, xy=(6, 4)):
    d = ImageDraw.Draw(im); w = d.textlength(t); x, y = xy
    d.rectangle([x - 3, y - 1, x + w + 3, y + 12], fill=(0, 0, 0)); d.text(xy, t, fill=(255, 220, 90))

def write_png(ref, ren, ren0, diff, both, path):
    I = lambda a: Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    d = np.where(both, diff, 0)[..., None]
    dm = np.where(d > 0, np.array([1., .25, .1]), np.array([.1, .4, 1.])) * np.minimum(np.abs(d) * 5, 255)
    w, h = SIZE[0] // 2, SIZE[1] // 2
    top = Image.new('RGB', (w * 3, h))
    for i, (a, t) in enumerate(((ref, 'REFERENCE'), (ren0, 'RENDER'), (dm, 'low-pass difference x5: red = render too bright, blue = too dark'))):
        t_ = I(a).resize((w, h), Image.LANCZOS); label(t_, t); top.paste(t_, (i * w, 0))
    def sheet(scale, cols):
        c = int(CW * scale); g = 6; n = len(CROPS); r = -(-n // cols)
        s = Image.new('RGB', (cols * (2 * c + g), r * (c + g)), (40, 40, 40))
        for i, (nm, x, y) in enumerate(CROPS):
            for j, (a, t) in enumerate(((ref, 'ref  '), (ren, 'render  '))):
                t_ = I(a).crop((x, y, x + CW, y + CW)).resize((c, c), Image.BICUBIC); label(t_, t + (nm if not j else ''))
                s.paste(t_, ((i % cols) * (2 * c + g) + j * c, (i // cols) * (c + g)))
        return s
    s = sheet((w * 3 / 4 - 6) / 2 / CW, 4)
    im = Image.new('RGB', (w * 3, h + s.height)); im.paste(top, (0, 0)); im.paste(s, (0, h)); im.save(path)
    p2 = os.path.splitext(path)[0] + '_crops.png'; sheet(2, 2).save(p2)
    print(f'\nwrote {path} and {p2}')

if __name__ == '__main__': main()
