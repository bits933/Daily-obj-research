#!/usr/bin/env python3
"""Flat snow patch prototype: height field + studio light, compared with the photo.

    python3 snow_patch.py out.png [--seed 11]

Units: 1 px = 0.001 badge width (W), as in compare.py. The patch is 512x512
samples at 0.5 px, i.e. 0.256 W across. Every noise here has a line-by-line twin
in snow_noise.glsl (same integer hash), so the numbers carry over.
Tuned by eye first, band statistics second: matching the statistics alone gave a
patch with the right numbers and the wrong look.
"""
import argparse, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import compare as C

N, DX = 512, 0.5                     # samples, px (0.001 W) per sample
LAM = [160, 80, 40, 20, 10, 5, 2.5]  # octave wavelengths, px
AMP = 0.011                          # height rms / wavelength for gain 1 (equal slope per octave)

# oct = gain per octave; lump = (height gain, coverage 0..1); crumb = density; fleck = fibre brightness; cav = cavity glow
PRESETS = {
 'field': dict(oct=[4.4, 3.0, 1.8, 0.9, .6, .45, .3], lump=(.28, .50), crumb=.02, fleck=3.3, cav=.20),
 'crust': dict(oct=[7.0, 3.8, 1.6, 0.7, .6, .45, .3], lump=(.50, .85), crumb=.08, fleck=2.6, cav=.30),
 'Rtop':  dict(oct=[5.0, 4.4, 2.5, 1.2, .7, .45, .3], lump=(.50, .60), crumb=.04, fleck=3.0, cav=.25),
}
TARGET = {'field': 'field_left', 'crust': 'field_crust', 'Rtop': 'R_top'}       # region for the statistics
CROP = {'field': (222, 330, 170), 'crust': (235, 695, 170), 'Rtop': (437, 335, 115)}  # ref x, y, size shown

# ---------- hash + noises (twins of snow_noise.glsl) ----------
U = np.uint32
def pcg3(x, y, z):
    x, y, z = [np.asarray(v).astype(np.int64).astype(U) for v in (x, y, z)]
    k, a = U(1664525), U(1013904223)
    with np.errstate(over='ignore'):
        x = x * k + a; y = y * k + a; z = z * k + a
        x = x + y * z; y = y + z * x; z = z + x * y
        x = x ^ (x >> U(16)); y = y ^ (y >> U(16)); z = z ^ (z >> U(16))
        x = x + y * z; y = y + z * x; z = z + x * y
    f = 1.0 / 4294967296.0
    return x * f, y * f, z * f

def gnoise(x, y, seed):
    """2-D gradient noise, scaled to rms 1"""
    ix, iy = np.floor(x), np.floor(y); fx, fy = x - ix, y - iy
    ux, uy = fx**3 * (fx * (fx * 6 - 15) + 10), fy**3 * (fy * (fy * 6 - 15) + 10)
    def g(a, b):
        h, _, _ = pcg3(ix + a, iy + b, np.full(ix.shape, seed)); t = 6.2831853 * h
        return np.cos(t) * (fx - a) + np.sin(t) * (fy - b)
    v0 = g(0, 0) * (1 - ux) + g(1, 0) * ux; v1 = g(0, 1) * (1 - ux) + g(1, 1) * ux
    return (v0 * (1 - uy) + v1 * uy) * 4.0

def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def smax(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k; return np.maximum(a, b) + h * h * k * .25

def lumps(x, y, cell, cover, seed, soft):
    """packed rounded lumps: smooth-max of sphere caps, radius .35-.75 cell. Height in px."""
    ix, iy = np.floor(x / cell), np.floor(y / cell); h = np.zeros_like(x)
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            cx, cy = ix + i, iy + j
            a, b, c = pcg3(cx, cy, np.full(x.shape, seed)); d, e, _ = pcg3(cx, cy, np.full(x.shape, seed + 1))
            r = cell * (.35 + .40 * d * d)
            q = np.hypot(x - (cx + a) * cell, y - (cy + b) * cell) / r
            cap = r * .55 * (1 - q * q) * (c < cover)
            h = smax(h, np.maximum(cap, 0), soft * cell)
    return h

def crumbs(x, y, cell, cover, seed):
    """loose crumbs: near-spheres sitting on the surface, radius .1-.32 cell, strongly skewed to small"""
    wx, wy = x + 1.0 * gnoise(x / 7, y / 7, seed + 7), y + 1.0 * gnoise(x / 7, y / 7, seed + 8)
    ix, iy = np.floor(x / cell), np.floor(y / cell); h = np.zeros_like(x)
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            cx, cy = ix + i, iy + j
            a, b, c = pcg3(cx, cy, np.full(x.shape, seed)); d, _, _ = pcg3(cx, cy, np.full(x.shape, seed + 1))
            r = cell * (.10 + .22 * d**3)
            q2 = ((wx - (cx + a) * cell)**2 + (wy - (cy + b) * cell)**2) / (r * r)
            h = np.maximum(h, r * 1.25 * np.sqrt(np.maximum(1 - q2, 0)) * (c < cover))
    return h

def wisp(x, y, l, seed):
    """one layer of short curly bright fibres of width ~l/6: thin zero-crossings of warped noise, broken up by a mask. 0..1"""
    wx = x + .45 * l * gnoise(x / (1.4 * l), y / (1.4 * l), seed); wy = y + .45 * l * gnoise(x / (1.4 * l), y / (1.4 * l), seed + 1)
    n = gnoise(wx / l, wy / l, seed + 2); m = gnoise(x / (.9 * l) + 5.2, y / (.9 * l) - 3.7, seed + 3)
    return ss(-.9, 1.3, m) / (1 + (n / .26)**2)

WISP = [(16, .40), (9.5, .75), (6.0, 1.0), (3.8, 1.35)]      # (scale px, weight)
def wisps(x, y, seed):
    f = 0
    for i, (l, w) in enumerate(WISP):
        c, q = np.cos(1.1 * i), np.sin(1.1 * i); f = f + w * (wisp(c * x + q * y + 31 * i, c * y - q * x, l, seed + 5 * i) - .12)
    return f                                                   # mean ~0, rms ~.35

# ---------- height ----------
def height(x, y, p, seed=11):
    h = np.zeros_like(x)
    # warp gives the torn, non-gaussian look of crust
    wx = 3 * gnoise(x / 23, y / 23, seed + 90); wy = 3 * gnoise(x / 23, y / 23, seed + 91)
    for k, (l, g) in enumerate(zip(LAM, p['oct'])):
        c, s = np.cos(.7 * k), np.sin(.7 * k); u, v = c * (x + wx) + s * (y + wy), -s * (x + wx) + c * (y + wy)
        h += AMP * l * g * gnoise(u / l + 17.3 * k, v / l - 9.1 * k, seed + k)
    g, cov = p['lump']
    patch = ss(-.6, .8, gnoise(x / 95, y / 95, seed + 40) + 2 * (cov - .5))       # clusters
    h += g * patch * (.60 * lumps(x + wx, y + wy, 46, .7, seed + 20, .12) + .45 * lumps(x + wx, y + wy, 19, .75, seed + 22, .10)
                      + .35 * lumps(x + wx, y + wy, 8.5, .8, seed + 24, .10))
    cr = crumbs(x, y, 26, p['crumb'] * 2.2 * patch, seed + 30)
    return h + .8 * cr

# ---------- light ----------
KEY_AZ, KEY_EL, KEY_HALF = 8.0, 28.0, 20.0    # deg: clockwise from 12 o'clock, above the surface, half-size of the softbox
KEY, AMB = 0.78, 0.22                         # share of key and sky at an open, flat point
SSS = [(0.7, .45), (3.0, .30), (10.0, .25)]      # (sigma px, weight) of the irradiance blur
def shade(h):
    """linear radiance relative to an open flat surface (=1)"""
    H = h / DX; yy, xx = np.mgrid[0:h.shape[0], 0:h.shape[1]].astype(np.float32)
    steps = np.geomspace(1.5, 110, 13)
    def horizon(az):
        dx, dy = np.sin(np.radians(az)), -np.cos(np.radians(az)); t = np.zeros_like(H)
        for s in steps:
            q = ndi.gaussian_filter(H, s * .12) if s > 6 else H
            t = np.maximum(t, (ndi.map_coordinates(q, [yy + dy * s, xx + dx * s], order=1, mode='reflect') - H) / s)
        return np.arctan(t)
    gy, gx = np.gradient(H); nz = 1 / np.sqrt(1 + gx * gx + gy * gy)
    vis = 0
    for d in (-KEY_HALF * .7, 0, KEY_HALF * .7):
        hz = np.degrees(horizon(KEY_AZ + d)); vis = vis + ss(KEY_EL + KEY_HALF, KEY_EL - KEY_HALF, hz) / 3
    a, e = np.radians(KEY_AZ), np.radians(KEY_EL)
    ndl = (-gx * np.sin(a) * np.cos(e) + gy * np.cos(a) * np.cos(e) + np.sin(e)) * nz
    w = np.sin(np.radians(KEY_HALF))
    ndl = np.where(ndl > w, ndl, np.maximum(ndl + w, 0)**2 / (4 * w)) / np.sin(e)
    ao = np.mean([np.cos(horizon(q))**2 for q in range(0, 360, 45)], 0) * (.5 + .5 * nz)
    E = KEY * ndl * vis + AMB * ao
    direct = KEY * ndl * vis / np.maximum(E, 1e-3)
    return sum(w_ * (E if s == 0 else ndi.gaussian_filter(E, s / DX)) for s, w_ in SSS), direct

def encode(l):
    l = np.clip(l, 0, 1); return np.where(l < .0031308, l * 12.92, 1.055 * l**(1 / 2.4) - .055)

def tint(l):   # l: encoded luma 0..1 -> rgb, fitted to the photo, max error 1/255
    r = l * (.0465 - .2612 * l + .2907 * l * l - .0835 * l**3); g = l * (-.004 + .0159 * l - .0229 * l * l + .0108 * l**3)
    b = l * (-.0971 + .6118 * l - .6303 * l * l + .1393 * l**3)
    return np.clip(np.stack([l + r, l + g, l + b], -1), 0, 1)

def render(p, mean, seed=11):
    y, x = np.mgrid[0:N, 0:N].astype(np.float64) * DX
    h = height(x, y, p, seed); E, direct = shade(h)
    fl = wisps(x, y, seed + 60) * (1 + .2 * gnoise(x / 60, y / 60, seed + 85))      # some areas are crisper than others
    a, b, c = pcg3(np.floor(x / 2.6), np.floor(y / 2.6), np.full(x.shape, seed + 80))      # rare tiny specks
    fl = fl + 1.6 * c * c * (a < .035) * np.exp(-(((x / 2.6) % 1 - .5)**2 + ((y / 2.6) % 1 - .5)**2) * 12)
    # grain rides on exposure: strong in light, half as strong in the creases
    E = E * (1 + .16 * p['fleck'] * fl * (.35 + .65 * direct / KEY))
    # cavity: tops of small lumps glow, gaps between them sink (light leaking through thin convex snow)
    cav = h - ndi.gaussian_filter(h, 5 / DX); E = E * np.exp(p['cav'] * np.clip(cav / 3, -1.5, 1.5))
    lin = lambda v: ((v + .055) / 1.055)**2.4
    E *= lin(mean / 255) / E.mean()
    return h, encode(E)

def to_ref2(l):        # box-filter to ref2 sampling (1.19279 px)
    s = 1.19279 / DX; g = ndi.gaussian_filter(l, .42 * s); n = int(N / s)
    y, x = np.mgrid[0:n, 0:n] * s + s / 2; return ndi.map_coordinates(g, [y, x], order=1)

def stats(L, m):
    b, _ = C.bands(L, np.ones(L.shape, bool)); c = [float(q[m].std()) for q in b[:6]]
    return np.array(c), np.array([C.skew(q[m]) for q in b[:5]])

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('out'); ap.add_argument('--seed', type=int, default=11); a = ap.parse_args()
    r2 = C.load(os.path.join(C.REFDIR, 'ref2.png'), False); L2 = C.luma(r2); m2 = C.objmask(L2); b2, _ = C.bands(L2, m2)
    ia, _, tx, ty = C.REG; inv = lambda X, Y: ((X - tx) / ia, (Y - ty) / ia)
    S = 600; sheet = Image.new('RGB', (len(PRESETS) * (S + 6), 2 * S + 6), (40, 40, 40)); np.set_printoptions(precision=2, suppress=True, linewidth=160)
    for k, (nm, p) in enumerate(PRESETS.items()):
        m = C.poly(C.REGIONS[TARGET[nm]], L2.shape, inv) & m2; m[818:] = 0
        tc = np.array([b[m].std() for b in b2[:6]]); ts = np.array([C.skew(b[m]) for b in b2[:5]])
        h, l = render(p, float(L2[m].mean()), a.seed + 1000 * k); q = to_ref2(l) * 255
        inner = np.zeros(q.shape, bool); inner[12:-12, 12:-12] = 1; c, s = stats(q, inner)
        print(f"{nm:6s} band std photo {tc}  patch {c}  ratio {c / tc}\n       skew     photo {ts}  patch {s}   height rms {h.std():.1f} px")
        x, y, w = CROP[nm]; x2, y2 = inv(x, y); n = round(w / ia)
        A = Image.fromarray(r2.astype(np.uint8)).crop((round(x2), round(y2), round(x2) + n, round(y2) + n)).resize((S, S), Image.BICUBIC)
        B = Image.fromarray((tint(q[14:14 + n, 14:14 + n] / 255) * 255).round().astype(np.uint8)).resize((S, S), Image.BICUBIC)
        C.label(A, f'photo: {nm}'); C.label(B, 'prototype'); sheet.paste(A, (k * (S + 6), 0)); sheet.paste(B, (k * (S + 6), S + 6))
    sheet.save(a.out); print('wrote', a.out)

if __name__ == '__main__': main()
