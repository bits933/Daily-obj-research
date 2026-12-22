#!/usr/bin/env python3
"""
Snow-melt prototype for the buried-badge shader.  numpy + Pillow only.

One call of step() == one pass of melt_update.glsl (same order, same names).
Units: mm, s, degC, kW/m2, kJ, kg.   1 mm water equivalent (w.e.) == 1 kg/m2.
Row 0 is the TOP of the picture, gravity is +row.

  python3 melt_prototype.py --dial 100 --tmax 24 --shots 0,4,8,12,16,20 --out DIR
  python3 melt_prototype.py --selftest            # mass budget, float32 + float64

State   s0 = I  ice, mm w.e.          s1 = P  enamel plate temperature, degC
             W  liquid in the pores        R  free-water exchange, mm/s (+source,-sink)
             T  snow temperature           L  basal looseness 0..1
             A  wet age / coarseness       O  distance slid, mm
Static  RHO dry density kg/m3, I0 pristine ice load mm w.e.,
        ABS enamel absorptivity (0 = no plate there), NOI 0..1 noise
"""
import argparse, os, re
import numpy as np
from PIL import Image, ImageDraw

# outline from the simple-icons package, 24-unit view box
SVG = "M5.971 6.816h3.241c1.469 0 2.741-.448 2.741-2.084 0-1.3-1.117-1.576-2.19-1.576H6.748l-.777 3.66Zm12.834 8.753h5.168l-4.664 3.228.755 5.087-4.041-3.07L10.599 24l2.536-5.392s-2.95-3.075-2.947-3.075c-.198-.262-.265-.936-.265-1.226 0-.367.024-.739.049-1.134.028-.451.058-.933.058-1.476 0-1.338-.59-2.038-2.036-2.038H5.283l-1.18 5.525H.026L3.269 0h7.672c2.852 0 5.027.702 5.027 3.936 0 2.276-1.12 3.894-3.592 4.233v.045c1.162.276 1.598 1.062 1.598 2.527 0 .585-.018 1.098-.034 1.581-.015.428-.03.834-.03 1.243 0 .525.137 1.382.48 1.968h.567l3.028-5.06.82 5.096Zm-1.233-2.948-2.187 3.654h-3.457l2.103 2.189-1.73 3.672 3.777-2.218 2.976 2.263-.553-3.731 3.093-2.139h-3.43l-.592-3.69Z"
DOMAIN = 120.0        # mm across the grid
BADGE  = 100.0        # mm across the badge

# ------------------------------------------------------------------ constants
class C:
    LF   = 334.0      # kJ/kg   latent heat of fusion
    CI   = 2.1        # kJ/kg/K specific heat of ice
    RHOI = 917.0      # kg/m3
    RHOW = 560.0      # dry density that soaked snow settles to
    HC   = 0.13       # kW/m2/K convective coefficient (hot-air gun range)
    HB   = 0.90       # kW/m2/K plate <-> snow base contact
    CP   = 3.9        # kJ/m2/K plate heat capacity (0.5 mm steel + 1 mm glass enamel)
    KP   = 6.3        # mm2/s   plate lateral diffusivity
    KS   = 0.35       # mm2/s   snow lateral diffusivity
    ALBD, ALBW = 0.80, 0.42   # broadband albedo dry / soaked (lamp spectrum)
    EXTD, EXTW = 0.35, 0.80   # mm w.e., e-folding depth of the heating light
    CURV = 1.2        # gain of convex-edge heating
    RT   = 2.0        # mm, radius of the curvature stencil
    SIRR = 0.07       # irreducible saturation
    SSEEP= 0.80       # saturation at a lower edge before it lets water go
    KD, KW = 8.0, 30.0        # mm/s saturated Darcy velocity, dry-grain / coarse
    DCAP = 2.6        # mm2/s   capillary spreading
    AGE  = 0.30       # 1/s     wet ageing rate at full saturation
    HE   = 0.60       # kW/m2/K melt-back at a bare rim, per mm of rim height
    VSL  = 2.0        # mm/s    slide speed of a fully loosened slab
    VCR  = 0.08       # mm/s    creep speed of saturated snow 6 mm thick
    VLIP = 4.0        # mm/s    wet crust hanging off the badge edge drops away
    LRATE= 0.35       # 1/s     how fast a contact loosens
    IJAM = 4.6        # mm w.e. slush cannot pile up beyond about this
    IBARE= 0.03       # mm w.e. below this the cell is bare
    FROST= 0.16       # mm w.e./s deposition at -20 degC (about 1000x real time)
    CHILL= 1.0        # kW/m2/K back-side cooling of the plate when the dial is below 0

def dial_to_heat(d):
    """dial in degC (-20..100) -> (air temperature degC, irradiance kW/m2)"""
    return (d, 0.0) if d <= 0 else (d*1.5, 55.0*(d/100.0)**1.7 + 1.5*min(d/5.0, 1.0))

# ------------------------------------------------------------------ geometry
def svg_polys(path):
    tok = re.findall(r'[MmHhVvLlCcSsZz]|-?(?:\d+\.\d+|\.\d+|\d+)', path)
    i = 0; cmd = None; x = y = sx = sy = 0.0; px = py = 0.0; polys = []; cur = []
    def num():
        nonlocal i; v = float(tok[i]); i += 1; return v
    while i < len(tok):
        if tok[i].isalpha(): cmd = tok[i]; i += 1
        r = cmd.islower(); c = cmd.lower()
        if c == 'z':
            polys.append(cur); cur = []; x, y = sx, sy; continue
        if c == 'm':
            a, b = num(), num(); x, y = (x+a, y+b) if r else (a, b)
            sx, sy = x, y; cur = [(x, y)]; cmd = 'l' if r else 'L'; px, py = x, y
        elif c == 'h': a = num(); x = x+a if r else a; cur.append((x, y)); px, py = x, y
        elif c == 'v': a = num(); y = y+a if r else a; cur.append((x, y)); px, py = x, y
        elif c == 'l':
            a, b = num(), num(); x, y = (x+a, y+b) if r else (a, b); cur.append((x, y)); px, py = x, y
        else:
            if not cur: cur = [(x, y)]
            if c == 'c': q = [num() for _ in range(6)]
            else:
                q = [num() for _ in range(4)]
                q = [2*x-px-(x if r else 0), 2*y-py-(y if r else 0)] + q
            if r: q = [q[0]+x, q[1]+y, q[2]+x, q[3]+y, q[4]+x, q[5]+y]
            for t in np.linspace(0, 1, 17)[1:]:
                u = 1-t
                cur.append((u**3*x+3*u*u*t*q[0]+3*u*t*t*q[2]+t**3*q[4],
                            u**3*y+3*u*u*t*q[1]+3*u*t*t*q[3]+t**3*q[5]))
            px, py, x, y = q[2], q[3], q[4], q[5]
        if c in 'hvlcs' and not cur: cur = [(x, y)]
    return polys

def _gblur(a, s):
    r = max(1, int(3*s)); k = np.exp(-0.5*(np.arange(-r, r+1)/max(s, 1e-3))**2); k /= k.sum()
    p = np.pad(a, ((r, r), (0, 0)), 'edge'); a = sum(k[j]*p[j:j+a.shape[0]] for j in range(2*r+1))
    p = np.pad(a, ((0, 0), (r, r)), 'edge'); return sum(k[j]*p[:, j:j+a.shape[1]] for j in range(2*r+1))

def noise(n, cell_mm, seed, octaves=3, gain=0.5):
    """fbm, zero mean, about unit variance"""
    rng = np.random.default_rng(seed); out = np.zeros((n, n), np.float32); amp = 1.0
    for o in range(octaves):
        m = max(3, int(round(DOMAIN/cell_mm*2**o)) + 3)
        if m > 2*n: break
        g = Image.fromarray(rng.standard_normal((m, m)).astype(np.float32), 'F')
        k = int(n*m/(m-3)); g = np.asarray(g.resize((k, k), Image.BICUBIC))[:n, :n]
        out += amp*g; amp *= gain
    out -= out.mean(); return out/out.std()

def build_static(n):
    dx = DOMAIN/n; ss = 3; N = n*ss; k = N/DOMAIN
    def canvas(): 
        im = Image.new('L', (N, N), 0); return im, ImageDraw.Draw(im)
    o = (DOMAIN-BADGE)/2
    def rr(inset, rad):
        im, d = canvas(); d.rounded_rectangle([(o+inset)*k, (o+inset)*k, (DOMAIN-o-inset)*k, (DOMAIN-o-inset)*k], rad*k, fill=255)
        return np.asarray(im.resize((n, n), Image.BOX), np.float32)/255
    plate, inner = rr(0, 23), rr(8.0, 16)
    im = np.zeros((N, N), bool); sc = 2.72; ox, oy = 27.5, 26.0      # even-odd fill of R*
    for p in svg_polys(SVG):
        m, d = canvas(); d.polygon([((ox+a*sc)*k, (oy+b*sc)*k) for a, b in p], fill=255); im ^= np.asarray(m) > 0
    rs = np.asarray(Image.fromarray((im*255).astype(np.uint8)).resize((n, n), Image.BOX), np.float32)/255
    black = np.clip(rs + (plate-inner), 0, 1)
    snowmask = np.clip((_gblur(rr(-1.6, 24.5), 0.7/dx)-0.5)*2.2+0.5, 0, 1)
    relief = np.clip(_gblur(black, 0.8/dx)*2.0-0.35, 0, 1); relief = relief*relief*(3-2*relief)
    n1, n2, n3 = noise(n, 24, 1), noise(n, 6, 2, 2), noise(n, 1.6, 3, 2)
    h0 = 5.4 + 4.4*relief + (1.05-0.55*relief)*n1 + 0.55*n2 + 0.22*n3
    # powder drifted against the inside of the raised border, as in the photo
    h0 += 1.6*np.clip(_gblur(plate-inner, 3.5/dx)*2, 0, 1)*(1-relief)*np.clip(0.6+0.5*n2, 0, 1.5)
    h0 = np.clip(h0, 1.8, 13)*snowmask
    rho = np.clip(350*(1 + 0.16*noise(n, 14, 5, 3) + 0.05*n3), 220, 480)
    I0 = h0*rho/1000.0
    noi = np.clip(0.5+0.22*noise(n, 3.0, 7, 4, 0.7), 0, 1)
    ab = np.where(plate > 0.5, 0.55+0.40*black, 0.0)
    f = lambda a: a.astype(np.float32)
    return dict(RHO=f(rho), I0=f(I0), ABS=f(ab), NOI=f(noi), black=f(black), plate=f(plate), n=n, dx=dx)

def init_state(st, T0=-4.0, dtype=np.float32):
    z = np.zeros_like(st['I0'], dtype)
    I = np.where(st['I0'] > C.IBARE, st['I0'], 0).astype(dtype)
    return dict(I=I, W=z.copy(), T=z+T0, A=z.copy(), P=np.where(st['ABS'] > 0, z+T0, OFF).astype(dtype), R=z.copy(), L=z.copy(), O=z.copy(),
                F=z.copy(), drained=0.0, frost=0.0)

OFF = -99.0          # value of P where there is no plate

# ------------------------------------------------------------------ helpers
up = lambda a, k=1: np.roll(a, k, 0)       # value of the cell k rows ABOVE
dn = lambda a, k=1: np.roll(a, -k, 0)      # value of the cell k rows BELOW
lf = lambda a, k=1: np.roll(a, k, 1)
rt = lambda a, k=1: np.roll(a, -k, 1)
sat = lambda a: np.clip(a, 0, 1)
def sstep(a, b, x): t = sat((x-a)/(b-a)); return t*t*(3-2*t)
mix = lambda a, b, t: a+(b-a)*t

def rho_s(st, A): return mix(st['RHO'], np.maximum(st['RHO'], C.RHOW), A)
def height(st, I, A): return I*1000.0/rho_s(st, A)
def capacity(st, I, A): return I*(1000.0/rho_s(st, A) - 1000.0/C.RHOI)

def superbee(uu, u, d, c):
    """TVD face value: uu=upwind of donor, u=donor, d=receiver, c=Courant"""
    den = d-u; r = np.where(np.abs(den) > 1e-6, (u-uu)/np.where(np.abs(den) > 1e-6, den, 1), 0)
    phi = np.maximum(0, np.maximum(np.minimum(2*r, 1), np.minimum(r, 2)))
    return u + 0.5*(1-c)*phi*den

# ------------------------------------------------------------------ one pass
def step(s, st, dt, Tair, G, gun=None):
    dx = st['dx']; I, W, T, A, P, L, O = (s[k] for k in 'IWTAPLO')
    snow = I > C.IBARE
    h = height(st, I, A); cap = capacity(st, I, A)
    S = sat(W/np.maximum(cap, 1e-4)); Se = sat((S-C.SIRR)/(1-C.SIRR))
    plate = st['ABS'] > 0

    # ---- faces: slide of the matrix (cell -> cell below)
    v = np.where(plate, C.VSL*L*sstep(0.12, 0.7, I+W) + C.VCR*S*S*(h/6.0)**2, C.VLIP*sstep(0.25, 0.6, S))
    v = np.minimum(v, 0.15*dx/dt)
    def slide_out(I, v):                       # flux through the lower face
        vb = np.where(dn(snow), 0.5*(v+dn(v)), v)*(1-sstep(0.6*C.IJAM, C.IJAM, dn(I)))
        c = vb*dt/dx
        return np.where(snow, c*superbee(up(I), I, dn(I), c), 0)
    Fi = slide_out(I, v); FiU = up(Fi)
    wr = W/np.maximum(I, 1e-4)
    Fw = Fi*wr; FwU = up(Fw)

    # ---- faces: percolation (gravity), limited by donor and receiver
    K = mix(C.KD, C.KW, A)*mix(0.5, 1.7, st['NOI'])
    mob = np.maximum(W-C.SIRR*cap, 0); room = np.maximum(0.97*cap-W, 0)
    qg = dt/dx*K*h
    toSnow = np.minimum(np.minimum(qg*Se**3, 0.35*mob), 0.35*dn(room))
    toBare = np.minimum(qg*0.35*sat((S-C.SSEEP)/(1-C.SSEEP)), 0.4*mob)
    Fg = np.where(snow, np.where(dn(snow), toSnow, toBare), 0)
    inG = up(Fg); seep = np.where(snow, 0, inG); inG = np.where(snow, inG, 0)

    # ---- faces: capillary spreading, driven by saturation difference
    kc = min(C.DCAP*dt/dx**2, 0.11)       # above ~0.15 a pixel checkerboard grows with the seep limiter
    dW = 0
    for nb in (up, dn, lf, rt):
        Sb, Wb, cb, nb_s = nb(S), nb(W), nb(cap), nb(snow)
        f = kc*np.minimum(cap, cb)*(Sb-S)*sstep(0.03, 0.25, np.maximum(S, Sb))
        f = np.clip(f, -0.07*W, 0.07*Wb)
        dW = dW + np.where(snow & nb_s, f, 0)

    # ---- transport the state
    I1 = I - Fi + FiU
    W1 = W - Fw + FwU - Fg + inG + dW
    keep = np.maximum(I-Fi, 0); wgt = np.maximum(keep+FiU, 1e-6)
    has = (keep+FiU) > 1e-6
    T1 = np.where(has, (T*keep+up(T)*FiU)/wgt, T)
    A1 = np.where(has, (A*keep+up(A)*FiU)/wgt, 0)
    O1 = np.where(has, (O*keep+up(O)*FiU)/wgt + v*dt, 0)

    # ---- film water that touches snow is drunk by it
    room1 = np.maximum(0.97*capacity(st, I1, A1)-W1, 0)
    absorb = np.where(snow, np.minimum(np.minimum(s['F'], 0.5*room1), 6.0*dt), 0)
    W1 = W1 + absorb

    # ---- heat
    gx = np.clip(rt(h)-lf(h), -9, 9)/(2*dx); gy = np.clip(dn(h)-up(h), -9, 9)/(2*dx)
    area = np.sqrt(1+np.minimum(gx*gx+gy*gy, 2.0))
    k = max(1, int(round(C.RT/dx)))
    cx = h - 0.25*(up(h, k)+dn(h, k)+lf(h, k)+rt(h, k))
    expo = np.clip(1+C.CURV*cx/6.0, 0.45, 2.2)
    wet = 1-(1-0.6*A1)*(1-sstep(0.05, 0.6, S))
    alb = mix(C.ALBD, C.ALBW, wet)
    tau = np.exp(-I1/mix(C.EXTD, C.EXTW, wet))
    g = G + (0 if gun is None else gun)
    Ta = Tair + (0 if gun is None else gun*4.0)
    cov = I1/(I1+0.05)
    qs = g*(1-alb)*(1-tau)*np.minimum(expo, 1.4) + C.HC*(Ta-T1)*area*expo*np.where(plate, cov, 1)
    qb = C.HB*(P-T1)*cov*plate
    side = sum(np.where(nb(plate) & ~nb(snow), np.maximum(nb(P), 0), 0) for nb in (up, dn, lf, rt))
    qe = C.HE*side*np.minimum(h, 2.5)/dx*0.25*cov          # warm film licking the bare rim
    qs = np.where(plate, qs, qs*2.2)                        # crust hanging off the badge: heated on both sides
    lapT = sum(np.where(snow & nb(snow), nb(T)-T, 0) for nb in (up, dn, lf, rt))
    T1 = T1 + min(C.KS*dt/dx**2, 0.2)*lapT
    E = C.CI*I1*T1 + dt*(qs+qb+qe)
    m = np.clip(E/C.LF, -W1, I1)               # >0 melts, <0 refreezes
    I2 = I1-m; W2 = W1+m; E = E-m*C.LF
    left = np.maximum(E, 0)                     # heat with nothing left to melt
    T2 = np.where(I2 > 1e-4, np.clip(np.minimum(E, 0)/(C.CI*np.maximum(I2, 0.02)), -40, 0), np.minimum(Ta+0*I1, 0))

    # ---- enamel plate
    lapP = 0.04*sum(np.where(nb(plate), nb(P)-P, 0) for nb in (up, dn, lf, rt)) \
         + 0.11*sum(np.where(nb(P, 2) > -90, nb(P, 2)-P, 0) for nb in (up, dn, lf, rt))
    lapP = lapP*min(1.0, C.KP*dt/(0.48*dx*dx))
    qp = g*tau*st['ABS'] + C.HC*(Ta-P)*(1-cov)*0.6 - qb + (C.CHILL*(Tair-P) if Tair < 0 else 0)
    P2 = np.where(plate, np.clip(P+lapP+dt*qp/C.CP+left/C.CP, -40, 95), OFF)

    # ---- frost regrowth
    frost = 0
    if Tair < 0:
        I0 = st['I0']; full = sat(1-I2/np.maximum(I0, 1e-3))
        nbr = 0.25*(up(I)+dn(I)+lf(I)+rt(I))
        seed = sstep(0.62, 0.80, st['NOI'])                 # scratches, specks, dried drops
        cold = sat(-np.where(plate, np.minimum(P2, T2), T2)/20.0)*(Ta < 0)*(~plate | (P2 < 0))
        site = np.maximum(sat(nbr/0.10), np.where(plate, np.maximum(seed, 0.04), 0))
        tip = np.clip(1+0.6*cx, 0.5, 1.8)                    # lumps reach into the humid air
        frost = np.where(I0 > C.IBARE, C.FROST*0.5*I0*cold*site*tip*full**0.6*mix(0.6, 1.4, st['NOI'])*dt, 0)
        A1 = A1*I2/np.maximum(I2+frost, 1e-6)
        I2 = I2+frost

    # ---- wet ageing, looseness
    S2 = sat(W2/np.maximum(capacity(st, I2, A1), 1e-4))
    A2 = sat(A1 + dt*C.AGE*sstep(0.02, 0.5, S2)*(1-A1))
    tgt = sstep(4.0, 18.0, P)*sstep(0.30, 0.75, S2)
    lapL = sum(np.where(snow & nb(snow), nb(L)-L, 0) for nb in (up, dn, lf, rt))
    L2 = np.where(I2 > C.IBARE, sat(L + 0.2*lapL + dt*np.where(Ta > 0, C.LRATE*(tgt-L), -2.0*L)), 0)
    L2 = np.where(P2 <= 0, 0, L2)                # frozen on again

    # ---- what no longer fits, or no longer is snow, becomes free water
    cap2 = capacity(st, I2, A2); over = np.maximum(W2-cap2, 0)
    melting = (Ta >= 0) | (P2 > 0)
    bare = ((I2 < C.IBARE) & melting) | (~plate & (I2 < 0.25) & melting) | (~plate & ~snow & (FiU > 0))      # slush pushed over the lip drops off
    dump = np.where(bare, I2+W2, over)
    I2 = np.where(bare, 0, I2); W2 = np.where(bare, 0, W2-over)
    A2 = np.where(bare, 0, A2); O2 = np.where(bare, 0, O1)
    R = (seep+dump-absorb)/dt

    assert all(q.dtype == I.dtype for q in (I2, W2, T2, A2, P2, L2, O2))
    s.update(I=I2, W=W2, T=T2, A=A2, P=P2, R=R, L=L2, O=O2)
    s['frost'] += float(np.sum(frost, dtype=np.float64)) if Tair < 0 else 0.0

    # ---- STAND-IN for the liquid solver: a film that just runs down at 45 mm/s
    F = s['F'] + R*dt
    c = min(45.0*dt/dx, 0.9); out = F*c
    F = F-out+up(out)
    s['drained'] += float(np.sum(np.where(plate, 0, F), dtype=np.float64)); F = np.where(plate, F, 0)
    s['F'] = np.maximum(F, 0).astype(I.dtype)

def total(s):
    return sum(float(np.sum(s[k], dtype=np.float64)) for k in 'IWF') + s['drained'] - s['frost']

# ------------------------------------------------------------------ shading (see "How to shade it")
_cache = {}
def shade(s, st, scale=2):
    n = st['n']; N = n*scale
    if N not in _cache:
        _cache[N] = (noise(N, 0.9, 11, 3, 0.8), noise(N, 2.2, 12, 3, 0.7))
    gr, gr2 = _cache[N]
    big = lambda a: np.asarray(Image.fromarray(a.astype(np.float32), 'F').resize((N, N), Image.BICUBIC))
    I, W, A, F = big(s['I']), big(s['W']), sat(big(s['A'])), np.maximum(big(s['F']), 0)
    st2 = dict(RHO=big(st['RHO'])); dx = st['dx']/scale
    black, plate = big(st['black']), big(st['plate'])
    I = np.maximum(I, 0); S = sat(W/np.maximum(capacity(st2, I, A), 0.02))
    wet = 1-(1-0.6*A)*(1-sstep(0.05, 0.6, S))
    cover = sat((I + 0.10*gr*np.minimum(I/0.2, 1) - 0.06)/0.12)
    amp = 0.17*(1-0.7*wet)
    H = height(st2, I, A) + cover*amp*(gr + 0.8*gr2)
    gy, gx = np.gradient(H, dx); gx = np.clip(gx, -2.5, 2.5); gy = np.clip(gy, -2.5, 2.5)
    nz = 1/np.sqrt(1+gx*gx+gy*gy); nx, ny = -gx*nz, -gy*nz
    l = np.array([-0.45, -0.62, 0.64]); l /= np.linalg.norm(l); hv = l+np.array([0, 0, 1]); hv /= np.linalg.norm(hv)
    wrap = mix(0.45, 0.25, wet)
    dif = sat((nx*l[0]+ny*l[1]+nz*l[2]+wrap)/(1+wrap))
    ao = np.clip(1+0.14*(H-_gblur(H, 2.2/dx)), 0.35, 1.15)
    alb = mix(np.array([.93, .95, .98])[:, None, None], np.array([.50, .57, .63])[:, None, None], wet)
    ice = alb*(0.20+0.95*dif)*ao
    tr = np.exp(-I/mix(0.12, 0.42, wet)); tr = tr*cover + (1-cover)
    yellow = np.array([.98, .66, .07])[:, None, None]; logo = np.where(black > 0.5, 0.03, 1)*yellow*0.8+0.012
    edge = 0.18*np.exp(-((np.arange(N)[:, None]+np.arange(N)[None])/N-0.62)**2/0.004); logo = logo+edge*0.5
    logo = np.where(plate > 0.5, logo, 0.0)*(1-0.12*sat(F/0.1))
    ndh = sat(nx*hv[0]+ny*hv[1]+nz*hv[2]); p = mix(8, 140, wet)
    spec = (0.02+0.75*wet**2)*ndh**p*cover
    col = (ice*(1-tr)+logo*tr*mix(1, 0.85, cover))+spec
    film = (F > 0.012) & (cover < 0.4) & (plate > 0.5)
    fg = np.gradient(F, dx, axis=0); col = col + np.where(film, np.clip(-fg*0.5, 0, 0.35), 0)
    col = np.where((plate < 0.5) & (cover < 0.02), 0, col)
    return Image.fromarray((np.clip(col, 0, 1)**(1/2.0)*255).astype(np.uint8).transpose(1, 2, 0))

def run(dial, tmax, shots, n=256, fps=60, sub=4, out=None, tag='', dial2=None, tswitch=None, verbose=True, dtype=np.float32):
    st = build_static(n); s = init_state(st, dtype=dtype); dt = 1.0/fps/sub
    m0 = total(s); t = 0; k = 0; frames = []; log = []; shots = list(shots)
    field = (st['plate'] > .5) & (st['black'] < .05); rel = (st['black'] > .95); nst = int(round(tmax/dt))
    worst = 0
    for i in range(nst+1):
        if shots and t >= shots[0]-1e-6:
            frames.append((shots.pop(0), shade(s, st, 2 if n <= 256 else 1)))
        if i % int(round(1/dt)) == 0:
            err = (total(s)-m0)/m0; worst = max(worst, abs(err))
            cf = (s['I'] > C.IBARE)[field].mean(); cr = (s['I'] > C.IBARE)[rel].mean()
            log.append((t, s['I'].sum()/m0, s['W'].sum()/m0, cf, cr, s['P'][st['plate']>.5].max(), s['L'].max(), err))
        d = dial if (tswitch is None or t < tswitch) else dial2
        step(s, st, dt, *dial_to_heat(d)); t += dt
    if verbose:
        print(f"dial {dial}: worst relative mass error {worst:.2e}")
        for r in log[::max(1, len(log)//14)]:
            print("t=%5.1f ice=%.3f pore=%.3f coverField=%.2f coverRelief=%.2f Pmax=%.0f Lmax=%.2f err=%.1e" % r)
    if out:
        os.makedirs(out, exist_ok=True); w, hh = frames[0][1].size; nc = min(4, len(frames)); nr = (len(frames)+nc-1)//nc
        sh = Image.new('RGB', (w*nc, hh*nr)); d = ImageDraw.Draw(sh)
        for j, (tt, im) in enumerate(frames):
            sh.paste(im, (w*(j % nc), hh*(j//nc))); d.text((w*(j % nc)+8, hh*(j//nc)+6), f"dial {dial}  t={tt:g}s", fill=(255, 255, 255))
        sh.save(f"{out}/sheet_{tag or dial}.png")
    return s, st, log, worst

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); a = ap.add_argument
    a('--dial', type=float, default=100); a('--tmax', type=float, default=24); a('--shots', default='0,3,6,9,12,15,18,22')
    a('--n', type=int, default=256); a('--out', default=None); a('--tag', default=''); a('--sub', type=int, default=4)
    a('--dial2', type=float); a('--tswitch', type=float); a('--selftest', action='store_true')
    z = ap.parse_args()
    if z.selftest:
        for dt_ in (np.float32, np.float64):
            print(dt_.__name__); run(100, 24, [], n=192, dtype=dt_)
        run(100, 60, [], n=192, dial2=-20, tswitch=12)
    else:
        run(z.dial, z.tmax, [float(q) for q in z.shots.split(',')], n=z.n, out=z.out, tag=z.tag, dial2=z.dial2, tswitch=z.tswitch, sub=z.sub)
