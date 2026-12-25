"""Generate the Gnomes (wool felt Christmas) theme into client/public/cards/gnomes/.

Every picture is a stitched felt ornament: layered cut-outs with a soft shadow
and blanket-stitched edge, combed-wool beards, yarn pompoms, and a layer of
matted fibres blended over the top. That needs filters and thousands of
strands, far too heavy to draw live, so Chromium draws each card once and it
ships as a WebP:

- 56 full faces (`jade_2.webp`, `stars_q.webp`, `mah_jong.webp`...; the theme
  is in FULL_FACE_THEMES in client/src/theme.ts). Suits: jade = spruce,
  swords = mitten, pagodas = bell, stars = Dala horse. Courts: a young tomte
  with a lantern, Lucia, and the old tomte. The Phoenix is the Gävle goat.
- the back and the Dog / Dragon animation frames, under the usual .svg names
  (each one a small SVG wrapping its WebP), and two vector panel icons.
- `table.webp`: the seamless wool texture of the table.
- the theme achievement badge, `gnome-sweet-gnome.svg`, in the second folder.

Needs `npm install` (fonts), Pillow, and the `playwright` node package with
its Chromium. Names after the folders redraw only those pictures.

    python3 scripts/gen-gnomes-art.py client/public/cards/gnomes client/public/achievements [name...]
"""
import base64
import functools
import io
import json
import math
import os
import random
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
W, H = 200, 300  # card units


PIPS = {2: [(.5, 0), (.5, 1)], 3: [(.5, 0), (.5, .5), (.5, 1)], 4: [(0, 0), (1, 0), (0, 1), (1, 1)],
        5: [(0, 0), (1, 0), (.5, .5), (0, 1), (1, 1)], 6: [(0, 0), (1, 0), (0, .5), (1, .5), (0, 1), (1, 1)],
        7: [(0, 0), (1, 0), (.5, .25), (0, .5), (1, .5), (0, 1), (1, 1)],
        8: [(0, 0), (1, 0), (.5, .25), (0, .5), (1, .5), (.5, .75), (0, 1), (1, 1)],
        9: [(0, 0), (1, 0), (0, 1 / 3), (1, 1 / 3), (.5, .5), (0, 2 / 3), (1, 2 / 3), (0, 1), (1, 1)],
        10: [(0, 0), (1, 0), (.5, 1 / 6), (0, 1 / 3), (1, 1 / 3), (0, 2 / 3), (1, 2 / 3), (.5, 5 / 6), (0, 1), (1, 1)]}


RN = {11: 'J', 12: 'Q', 13: 'K', 14: 'A'}


_n = [0]


def uid(p='u'):
    _n[0] += 1
    return f'{p}{_n[0]}'


def pts(s):
    """'x,y x,y! ...' -> [(x, y, corner)]"""
    out = []
    for t in s.split():
        c = t.endswith('!')
        x, y = t.rstrip('!').split(',')
        out.append((float(x), float(y), c))
    return out


def _dirs(P, closed):
    n = len(P)
    D = []
    for i, (x, y, c) in enumerate(P):
        a = P[(i - 1) % n] if closed or i > 0 else P[i]
        b = P[(i + 1) % n] if closed or i < n - 1 else P[i]
        def u(p, q):
            dx, dy = q[0] - p[0], q[1] - p[1]
            L = math.hypot(dx, dy) or 1
            return dx / L, dy / L
        if c:
            D.append((u(a, P[i]), u(P[i], b)))
        else:
            d = u(a, b)
            D.append((d, d))
    return D


def cr(s, closed=True, k=.36):
    """Smooth path through points; a trailing ! makes a corner."""
    P = pts(s) if isinstance(s, str) else [(p[0], p[1], len(p) > 2 and p[2]) for p in s]
    D = _dirs(P, closed)
    n = len(P)
    d = f'M{P[0][0]:.1f} {P[0][1]:.1f}'
    for i in range(n if closed else n - 1):
        p, q = P[i], P[(i + 1) % n]
        L = math.hypot(q[0] - p[0], q[1] - p[1]) * k
        o, e = D[i][1], D[(i + 1) % n][0]
        d += f'C{p[0] + o[0] * L:.1f} {p[1] + o[1] * L:.1f} {q[0] - e[0] * L:.1f} {q[1] - e[1] * L:.1f} {q[0]:.1f} {q[1]:.1f}'
    return d + ('Z' if closed else '')


def sample(s, per=14):
    """Points along the open smooth curve."""
    P = pts(s) if isinstance(s, str) else [(p[0], p[1], False) for p in s]
    D = _dirs(P, False)
    out = []
    for i in range(len(P) - 1):
        p, q = P[i], P[i + 1]
        L = math.hypot(q[0] - p[0], q[1] - p[1]) * .36
        a, b = D[i][1], D[i + 1][0]
        c1, c2 = (p[0] + a[0] * L, p[1] + a[1] * L), (q[0] - b[0] * L, q[1] - b[1] * L)
        for j in range(per):
            t = j / per
            m = 1 - t
            out.append(tuple(m ** 3 * p[z] + 3 * m * m * t * c1[z] + 3 * m * t * t * c2[z] + t ** 3 * q[z] for z in (0, 1)))
    out.append((P[-1][0], P[-1][1]))
    return out


def norms(S):
    N = []
    for i in range(len(S)):
        a, b = S[max(0, i - 1)], S[min(len(S) - 1, i + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy) or 1
        N.append((-dy / L, dx / L))
    return N


def widths_at(ws, n):
    out = []
    for i in range(n):
        t = i / (n - 1) * (len(ws) - 1)
        j = min(int(t), len(ws) - 2)
        f = t - j
        f = f * f * (3 - 2 * f)
        out.append(ws[j] * (1 - f) + ws[j + 1] * f)
    return out


def tube(s, ws, a=0., b=1., cap=True):
    """Tapered outline around a curve; [a, b] picks a stretch of it."""
    S = sample(s)
    N = norms(S)
    Wd = widths_at(ws, len(S))
    i0, i1 = int(a * (len(S) - 1)), int(b * (len(S) - 1))
    L = [(S[i][0] + N[i][0] * Wd[i] / 2, S[i][1] + N[i][1] * Wd[i] / 2) for i in range(i0, i1 + 1)]
    R = [(S[i][0] - N[i][0] * Wd[i] / 2, S[i][1] - N[i][1] * Wd[i] / 2) for i in range(i0, i1 + 1)][::-1]
    f = lambda Q: ' '.join(f'{x:.1f} {y:.1f}' for x, y in Q)
    ce = f'A{Wd[i1] / 2:.1f} {Wd[i1] / 2:.1f} 0 0 0 {R[0][0]:.1f} {R[0][1]:.1f}L' if cap and Wd[i1] > 1 else 'L'
    cs = f'A{Wd[i0] / 2:.1f} {Wd[i0] / 2:.1f} 0 0 0 {L[0][0]:.1f} {L[0][1]:.1f}Z' if cap and Wd[i0] > 1 else 'Z'
    return f'M{f(L)}{ce}{f(R)}{cs}'


def at(s, ws, t):
    """(x, y, nx, ny, width) at fraction t of the tube."""
    S = sample(s)
    N = norms(S)
    i = int(t * (len(S) - 1))
    return (*S[i], *N[i], widths_at(ws, len(S))[i])


def circ(x, y, r, ry=None):
    ry = ry or r
    return f'M{x - r:.1f} {y:.1f}A{r} {ry} 0 1 0 {x + r:.1f} {y:.1f}A{r} {ry} 0 1 0 {x - r:.1f} {y:.1f}Z'


def rrect(x, y, w, h, r):
    return f'M{x + r} {y}H{x + w - r}A{r} {r} 0 0 1 {x + w} {y + r}V{y + h - r}A{r} {r} 0 0 1 {x + w - r} {y + h}H{x + r}A{r} {r} 0 0 1 {x} {y + h - r}V{y + r}A{r} {r} 0 0 1 {x + r} {y}Z'


def poly(*a):
    return 'M' + 'L'.join(f'{a[i]:.1f} {a[i + 1]:.1f}' for i in range(0, len(a), 2)) + 'Z'


def flatten(d, per=8):
    """Polygon of a cr() path (M and C commands only)."""
    n = [float(v) for v in d.replace('M', ' ').replace('C', ' ').replace('Z', ' ').split()]
    p, i, out = (n[0], n[1]), 2, []
    while i < len(n):
        a, b, c = (n[i], n[i + 1]), (n[i + 2], n[i + 3]), (n[i + 4], n[i + 5])
        for j in range(per):
            t = j / per
            m = 1 - t
            out.append(tuple(m ** 3 * p[z] + 3 * m * m * t * a[z] + 3 * m * t * t * b[z] + t ** 3 * c[z] for z in (0, 1)))
        p, i = c, i + 6
    return out


def inside(P, x, y):
    c = False
    for i in range(len(P)):
        (a, b), (e, f) = P[i - 1], P[i]
        if (b > y) != (f > y) and x < (e - a) * (y - b) / (f - b) + a:
            c = not c
    return c


def suit(k):
    if k == 'horse':
        return [('horse', 'suit', cr('5,40 7,31 20,17 28,9 32,0! 38,7 52,13 62,27 70,35 84,34 95,40 99,52 99,68! 92,64! 91,80 94,99! 76,99! 72,84 64,76 52,76 46,84 44,99! 25,99! 27,82 23,66 27,52 32,42 22,45 14,49 7,47'))]
    if k == 'tree':
        half = [(50, 1), (72, 30), (62, 29), (83, 57), (70, 56), (95, 87), (57, 84), (57, 99)]
        P = [(x, y, True) for x, y in half] + [(100 - x, y, True) for x, y in half[:0:-1]]
        return [('tree', 'suit', cr(P))]
    if k == 'mitten':
        return [('mitten', 'suit', cr('24,70! 20,44 24,18 34,5 47,1 60,7 68,22 70,40 78,30 89,26 96,34 92,46 82,60 74,70!')),
                ('cuff', 'trim', rrect(20, 73, 57, 25, 6))]
    if k == 'bell':
        return [('bell', 'suit', cr('50,12 64,17 74,32 78,56 84,70 96,80! 96,86! 4,86! 4,80! 16,70 22,56 26,32 36,17'))]


DOGT = '156,162 177,142 178,112 156,95 134,101 127,120'


DOGW = [14, 26, 31, 31, 27, 20, 12]


def dog():
    T, TW = DOGT, DOGW
    return [
        ('farleg1', 'fur2', cr('58,190! 62,222 57,232 56,243! 78,243! 80,200!')),
        ('farleg2', 'fur2', cr('122,190! 134,212 128,230 122,234 121,243! 143,243! 150,205!')),
        ('tail', 'fur', tube(T, TW)),
        ('body', 'fur', cr('84,140 112,150 148,146 166,160 168,184 162,200 168,214 163,230 166,244! 141,244! 143,234 148,220 142,206 130,200 112,206 100,206 97,226 99,244! 74,244! 75,234 79,222 76,206 64,196 54,176 54,152 64,138')),
        ('bib', 'light', cr('40,150! 34,168! 43,166! 42,186! 53,180! 58,204! 69,190! 78,204! 84,184! 95,188! 93,170! 103,170! 98,148!')),
        ('earL', 'fur', cr('34,122! 30,100 33,72! 48,84 60,104!')),
        ('earR', 'fur', cr('104,122! 108,100 105,72! 90,84 78,104!')),
        ('head', 'fur', cr('69,97 88,101 101,114 106,128 114,150! 103,146! 103,162! 91,157! 82,167 69,173 56,167 47,157! 35,162! 35,146! 24,150! 32,128 37,114 50,101')),
        ('mask', 'light', cr('69,126 76,120 88,121 92,130 86,138 90,150 80,163 69,168 58,163 48,150 52,138 46,130 50,121 62,120')),
        ('hat', 'hat', cr('48,106! 54,86 64,66 80,52 104,54! 90,64 88,80 90,106!')),
        ('brim', 'trim', tube('45,107 69,100 93,107', [12, 13, 12])),
        ('pom', 'trim', circ(107, 56, 8)),
    ]


GROT = 'rotate(13 100 190)'


def goat():
    """Upright straw goat; draw inside a GROT group. Horns, ears and beard are separate."""
    H1 = '70,103 82,76 108,62 134,74 138,98 122,108 112,97'
    leg = lambda x, dx=0: poly(x, 178, x + 15, 178, x + 14 + dx, 240, x + 1 + dx, 240)
    return [
        ('legF2', 'straw2', leg(90)), ('legB2', 'straw2', leg(116)),
        ('tail', 'straw', cr('140,152! 150,140 164,136! 160,146 162,154! 153,158 146,166!')),
        ('horn2', 'straw2', tube('62,102 66,76 84,58 106,52', [11, 10, 8, 3])),
        ('legF', 'straw', leg(72)), ('legB', 'straw', leg(130)),
        ('body', 'straw', cr('70,146 88,148 138,148 147,156 148,176 143,188 110,186 78,190 69,180 66,162')),
        ('neck', 'straw', cr('57,112! 74,102! 91,150! 67,160! 61,138')),
        ('beard', 'straw2', cr('40,130! 58,128! 57,146 48,166! 44,150')),
        ('ear', 'straw2', cr('78,108! 92,106 102,114! 90,120')),
        ('head', 'straw', cr('80,100 82,112 74,124 56,130 38,138 27,137 23,128 30,120 46,110 58,96 70,92')),
        ('horn', 'straw', tube(H1, [15, 14, 13, 11, 9, 7, 3])),
    ]


def flames_wing(side):
    """A raised wing whose feathers are flames; side = +1 right, -1 left. Returns (outer layer, inner layer)."""
    o = '104,176! 118,138 132,90 158,34! 157,52 160,62! 172,60 182,46! 184,70 172,92! 184,86 195,70! 194,96 176,121! 186,117 197,104! 192,130 170,148! 178,147 190,138! 178,164 150,176'
    n = '116,164! 128,134 140,96 152,62! 151,80 154,90! 162,84 168,76! 168,94 160,110! 168,108 176,100! 172,118 160,132! 166,132 173,127! 164,148 142,162'
    f = lambda q: cr([(x if side > 0 else 200 - x, y, c) for x, y, c in pts(q)])
    return ('wing', 'fire', f(o)), ('wingi', 'fire2', f(n))


def flame(x, y, ang, L, w, bend=.25):
    """A flame/feather from (x, y), pointing at ang degrees (0 = right, -90 = up), tip curling by bend."""
    a = math.radians(ang)
    def P(t, o):
        return x + math.cos(a) * L * t - math.sin(a) * o, y + math.sin(a) * L * t + math.cos(a) * o
    q = [(*P(0, 0), True), P(.25, w * .42), P(.55, w * .42 + L * bend * .15), P(.82, w * .1 + L * bend * .45), (*P(1, L * bend), True),
         P(.74, -w * .22 + L * bend * .12), P(.45, -w * .52), P(.2, -w * .36)]
    return cr(q)


def base_fire():
    o = [(28, 40, 24, -.25), (50, 56, 28, .2), (76, 50, 28, -.2), (102, 40, 28, .2), (128, 50, 28, -.2), (152, 58, 28, .22), (174, 40, 24, .25)]
    out = [(f'f{i}', 'fire', flame(x, 256, -90, L, w, b)) for i, (x, L, w, b) in enumerate(o)]
    inn = [(f'fi{i}', 'fire2', flame(x, 256, -90, L * .6, w * .55, b)) for i, (x, L, w, b) in enumerate(o)]
    return out, inn


DT = '86,96 110,112 108,138 84,160 78,190 102,214 140,212 160,190 146,166 122,172 122,200 144,226 172,233'


DW = [25, 25, 26, 29, 30, 28, 25, 22, 19, 16, 14, 11, 6]


def dragon():
    t0 = tube(DT, DW, .72, 1)
    t1 = tube(DT, DW, .40, .80)
    t2 = tube(DT, DW, 0, .47)
    tip = cr('168,228! 172,216! 192,234! 170,250! 170,238!')
    spikes = []
    for i in range(12):
        t = .07 + i * .034
        x, y, nx, ny, w = at(DT, DW, t)
        s = -1
        a, b = (x + s * nx * (w / 2 - 2), y + s * ny * (w / 2 - 2)), 9.5
        tx, ty = -ny * s, nx * s
        spikes.append(poly(a[0] - tx * 5, a[1] - ty * 5, a[0] + s * nx * b + tx * -3, a[1] + s * ny * b + ty * -3, a[0] + tx * 5, a[1] + ty * 5))
    return [
        ('wing', 'wing', cr('98,156! 116,112 122,82 126,34! 136,54 160,44 190,30! 184,52 182,72 196,100! 178,104 170,116 178,142! 156,142 136,152 118,172!')),
        ('tail', 'scale', t0), ('tip', 'wing', tip),
        ('coil', 'scale', t1),
        ('spikes', 'gold', ''.join(spikes)),
        ('front', 'scale', t2),
        ('leg', 'scale', cr('70,170 88,176 86,194 70,204 62,214 66,222 56,232! 52,224! 44,232! 42,223! 32,226! 38,214 50,206 56,190')),
        ('horn2', 'gold', tube('84,72 92,50 88,30', [10, 8, 2])),
        ('horn', 'gold', tube('92,78 108,62 112,40', [12, 9, 2])),
        ('jaw', 'scale', cr('86,94! 66,102 48,104 36,97! 30,92! 31,104 44,115 68,119 92,114!')),
        ('head', 'scale', cr('102,90 100,74 90,64 76,57! 70,64 58,69 46,68 40,60 37,51! 26,55 17,66 15,78 19,87! 25,84! 29,93! 35,86! 41,94! 47,87! 53,94! 59,89! 72,96 86,110 98,106')),
        ('ear', 'scale', cr('94,88! 106,82 120,86! 110,94 98,100!')),
    ]


def hat(cx, y, w, h, flop=1):
    """Tomte hat: base centred (cx, y), width w, height h, tip flopping to one side."""
    a = w / 2
    X = lambda k: cx + flop * a * k
    P = [(X(-1), y, 1), (X(-.86), y - h * .34), (X(-.48), y - h * .74), (X(.1), y - h), (X(.7), y - h * .9), (X(1.12), y - h * .55, 1),
         (X(.72), y - h * .62), (X(.62), y - h * .46), (X(.86), y - h * .24), (X(1), y, 1), (X(0), y - h * .09)]
    return cr(P), (X(1.12), y - h * .52)


def mahjong():
    h, tip = hat(100, 140, 96, 98, 1)
    beard = cr('66,130! 63,164 69,190 82,214 100,226 118,214 131,190 137,164 134,130!')
    return [
        ('bootL', 'boot', cr('66,236 88,234 96,240 96,252! 58,252! 58,244')), ('bootR', 'boot', cr('134,236 112,234 104,240 104,252! 142,252! 142,244')),
        ('body', 'coat', cr('58,140! 48,176 44,214 48,242! 152,242! 156,214 152,176 142,140!')),
        ('beard', 'beard', beard),
        ('armL', 'coat', tube('56,170 44,194 60,212', [20, 22, 18])), ('armR', 'coat', tube('144,170 156,194 140,212', [20, 22, 18])),
        ('porridge', 'cream', cr('68,196 80,187 100,184 120,187 132,196 100,204')),
        ('bowl', 'wood', cr('62,196! 100,203 138,196! 135,214 122,228 100,231 78,228 65,214')),
        ('mitL', 'mit', circ(63, 214, 10)), ('mitR', 'mit', circ(137, 214, 10)),
        ('butter', 'gold', cr('90,190! 99,186! 109,189! 100,194!')),
        ('hat', 'hat', h), ('nose', 'skin', circ(100, 146, 12, 10)),
        ('pom', 'trim', circ(tip[0], tip[1] + 4, 9)),
    ]


def jack():
    h, tip = hat(100, 122, 64, 70, -1)
    return [
        ('legs', 'sock', rrect(80, 206, 16, 36, 3) + rrect(104, 206, 16, 36, 3)),
        ('boots', 'boot', cr('78,236! 97,236! 97,252! 70,252! 71,243') + cr('122,236! 103,236! 103,252! 130,252! 129,243')),
        ('armL', 'suit', tube('80,166 66,184 64,204', [18, 17, 15])), ('mitL', 'mit', circ(64, 210, 8.5)),
        ('armR', 'suit', tube('118,168 134,172 142,158', [18, 16, 14])),
        ('body', 'suit', cr('82,158! 100,154 118,158! 126,186 131,216! 100,220 69,216! 74,186')),
        ('hair', 'hair', cr('70,122! 68,140 74,150! 82,136! 118,136! 126,150! 132,140 130,122!')),
        ('face', 'skin', circ(100, 134, 25, 24)),
        ('scarf', 'trim', cr('78,154! 100,164 122,154! 124,164 112,170 116,190! 104,190! 102,171 78,167!')),
        ('hat', 'hat', h), ('brim', 'trim', tube('70,123 100,115 130,123', [12, 13, 12])), ('pom', 'trim', circ(tip[0], tip[1] + 3, 7)),
        ('lanternTop', 'iron', cr('130,170! 142,160! 154,170!') ), ('lantern', 'glow', rrect(132, 171, 20, 25, 2)), ('lanternBase', 'iron', rrect(129, 195, 26, 6, 2)),
        ('mitR', 'mit', circ(142, 154, 8.5)),
    ]


def queen():
    C = []
    X = [76, 88, 100, 112, 124]
    for i, x in enumerate(X):
        top = [80, 74, 71, 74, 80][i]
        C.append((f'c{i}', 'candle', rrect(x - 3, top, 6, 102 - top + [2, -2, -4, -2, 2][i], 1)))
        C.append((f'fl{i}', 'flame', cr(f'{x},{top - 1} {x - 4.5},{top - 7} {x},{top - 19}! {x + 4.5},{top - 7}')))
    return [
        ('hair', 'hair', cr('100,100 122,100 132,120 134,150 142,176 138,204! 124,198 100,204 76,198 62,204! 58,176 66,150 68,120 78,100')),
        ('gown', 'white', cr('84,150! 100,146 116,150! 124,180 136,220 144,252! 100,256 56,252! 64,220 76,180')),
        ('hem', 'suit', cr('60,235! 100,240 140,235! 144,252! 100,256 56,252!')),
        ('sashtail', 'red', cr('96,186! 110,186! 116,226! 107,221! 100,228!')),
        ('sleeveL', 'white', cr('84,152! 70,168 66,190! 84,194! 98,178! 90,166')), ('sleeveR', 'white', cr('116,152! 130,168 134,190! 116,194! 102,178! 110,166')),
        ('sash', 'red', cr('76,184! 100,190 124,184! 126,193! 100,199 74,193!')),
        ('hands', 'skin', cr('92,180 100,170 108,180 100,187')),
        ('collar', 'suit', cr('84,148! 100,144! 116,148! 112,158 100,162 88,158')),
        ('face', 'skin', circ(100, 124, 22, 23)),
        ('fringe', 'hair', cr('77,126! 78,106 100,98 122,106 123,126! 116,112 100,110! 84,112')),
        *C,
        ('wreath', 'green', tube('74,109 86,103 100,101 114,103 126,109', [9, 11, 11, 11, 9])),
    ]


def king():
    h, tip = hat(100, 122, 74, 80, 1)
    crown = cr('60,126! 57,94! 71,108! 79,88! 90,104! 100,82! 110,104! 121,88! 129,108! 143,94! 140,126! 100,132')
    beard = cr('64,124! 58,156 60,186 72,214 88,232 100,246! 112,232 128,214 140,186 142,156 136,124!')
    return [
        ('boots', 'boot', cr('74,240! 97,240! 97,254! 66,254! 66,246') + cr('126,240! 103,240! 103,254! 134,254! 134,246')),
        ('body', 'suit', cr('68,144! 52,178 47,214 50,246! 150,246! 153,214 148,178 132,144!')),
        ('fur', 'trim', cr('50,234! 100,240 150,234! 150,248! 100,252 50,248!')),
        ('armL', 'suit', tube('62,160 50,184 58,206', [19, 21, 18])), ('armR', 'suit', tube('138,160 150,184 142,206', [19, 21, 18])),
        ('mitL', 'mit', circ(61, 210, 9)), ('mitR', 'mit', circ(139, 210, 9)),
        ('beard', 'beard', beard),
        ('hat', 'hat', h),
        ('stL', 'beard', cr('100,150! 86,144 70,150 60,164! 76,168 92,164')), ('stR', 'beard', cr('100,150! 114,144 130,150 140,164! 124,168 108,164')),
        ('nose', 'skin', circ(100, 143, 12, 10)),
        ('crown', 'gold', crown),
        ('pom', 'trim', circ(tip[0], tip[1] + 4, 8)),
    ]


def lights():
    """String of Christmas lights wound round the dragon: [(cord path, [(x, y, angle)])]."""
    out = []
    for t, sag in ((.13, 1), (.27, 1), (.41, 1), (.60, 1)):
        x, y, nx, ny, w = at(DT, DW, t)
        tx, ty = -ny, nx
        h = w / 2 - .5
        P = [(x + nx * h * k + tx * 7 * (1 - k * k) * sag, y + ny * h * k + ty * 7 * (1 - k * k) * sag) for k in (-1, -.55, 0, .55, 1)]
        out.append((P, [P[1], P[2], P[3]]))
    return out


CREAM, RED, GREEN, NAVY, GOLD = '#F7EEDC', '#CB2630', '#1F7A48', '#24478F', '#E5A21D'


SC = dict(horse='#D2232E', tree='#17804A', mitten='#23499C', bell='#E09612')


IDX = dict(horse='#C81E2A', tree='#12703F', mitten='#1C3E8A', bell='#C97F06')


PANEL = {11: '#A9D3E6', 12: '#E58FA6', 13: '#B49ADB'}


SKIN = '#F3C6A2'


rnd = random.Random(7)


@functools.lru_cache(None)
def fibre():
    """Matted wool: thousands of short pale and dark hairs on mid grey, blended over the art with soft-light."""
    r = random.Random(4)
    im = Image.new('L', (900, 1350), 128)
    d = ImageDraw.Draw(im)
    for _ in range(52000):
        x, y = r.uniform(-10, 910), r.uniform(-10, 1360)
        d.line(hair(r, x, y, r.uniform(6, 20)), fill=r.choice((60, 85, 100, 160, 185, 215)), width=1)
    return im.filter(ImageFilter.GaussianBlur(.6))


def hair(r, x, y, L):
    """A short curved strand starting at (x, y)."""
    a, c = r.uniform(0, math.tau), r.uniform(-1.1, 1.1)
    return [(x + math.cos(a + c * t / 4) * L * t / 4, y + math.sin(a + c * t / 4) * L * t / 4) for t in range(5)]


@functools.lru_cache(None)
def fibre_uri():
    buf = io.BytesIO()
    fibre().save(buf, 'PNG')
    return data_uri(buf.getvalue(), 'image/png')


def data_uri(data, mime):
    return f'data:{mime};base64,' + base64.b64encode(data).decode()


DEFS = ('<filter id="fs" x="-15%" y="-15%" width="130%" height="135%"><feDropShadow dx=".8" dy="1.9" stdDeviation="1.5" flood-color="#1a0f0a" flood-opacity=".5"/></filter>'
        '<filter id="fss" x="-15%" y="-15%" width="130%" height="135%"><feDropShadow dx=".4" dy=".9" stdDeviation=".7" flood-color="#1a0f0a" flood-opacity=".45"/></filter>'
        '<filter id="fuzz" x="0" y="0" width="200" height="300" filterUnits="userSpaceOnUse"><feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="2" seed="5"/><feDisplacementMap in="SourceGraphic" scale="1.5"/></filter>'
        '<filter id="fluff" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".16" numOctaves="2" seed="8"/><feDisplacementMap in="SourceGraphic" scale="2.4"/></filter>'
        '<filter id="b1" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.8"/></filter>'
        '<radialGradient id="ball" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#3a1408" stop-opacity=".38"/></radialGradient>')


def mix(c, d, t):
    a, b = [[int(q[i:i + 2], 16) for i in (1, 3, 5)] for q in (c, d)]
    return '#' + ''.join(f'{round(x + (y - x) * t):02x}' for x, y in zip(a, b))


def piece(d, col, thread=None, k=1., sh='fs', tick=3.6, gap=4.4, inner=''):
    """One felt shape. thread=None leaves the edge plain; k scales the stitches."""
    c = uid('c')
    o = f'<clipPath id="{c}"><path d="{d}"/></clipPath><g filter="url(#{sh})"><path d="{d}" fill="{col}"/></g><g clip-path="url(#{c})">'
    o += f'<path d="{d}" fill="none" stroke="{mix(col, "#1a0a05", .55)}" stroke-width="{4.5 * k}" opacity=".42" filter="url(#b1)"/><path d="{d}" fill="none" stroke="#fff" stroke-width="{1.4 * k}" opacity=".22" transform="translate({.5 * k} {.9 * k})"/>'
    o += inner
    if thread:
        o += (f'<path d="{d}" fill="none" stroke="{thread}" stroke-width="{2 * tick * k}" stroke-dasharray="{.95 * k} {gap * k}"/>'
              f'<path d="{d}" fill="none" stroke="{thread}" stroke-width="{1.5 * k}"/>')
    return o + '</g>'


def run(d, col, w=1.1, dash='3.4 2.4', op=1):
    """Running stitch."""
    return (f'<path d="{d}" fill="none" stroke="#000" stroke-width="{w}" stroke-dasharray="{dash}" stroke-linecap="round" opacity=".25" transform="translate(.3 .6)"/>'
            f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{w}" stroke-dasharray="{dash}" stroke-linecap="round" opacity="{op}"/>')


def solid(d, col, w=1.2):
    return run(d, col, w, 'none')


def fl(x, y, r, col, w=1.1, n=6):
    """Embroidered snowflake."""
    o = ''
    for i in range(n):
        a = math.tau * i / n - math.pi / 2
        c, s = math.cos(a), math.sin(a)
        o += f'M{x:.1f} {y:.1f}L{x + c * r:.1f} {y + s * r:.1f}'
        for q in (-.7, .7):
            o += f'M{x + c * r * .55:.1f} {y + s * r * .55:.1f}L{x + c * r * .55 + math.cos(a + q) * r * .36:.1f} {y + s * r * .55 + math.sin(a + q) * r * .36:.1f}'
    return solid(o, col, w)


def ht(x, y, s, col, thread=None):
    d = f'M{x} {y + s * .5:.2f}C{x - s * .9:.2f} {y - s * .1:.2f} {x - s * .45:.2f} {y - s * .75:.2f} {x} {y - s * .25:.2f}C{x + s * .45:.2f} {y - s * .75:.2f} {x + s * .9:.2f} {y - s * .1:.2f} {x} {y + s * .5:.2f}Z'
    return piece(d, col, None, .5, 'fss') + (run(d, thread, .8, '1.8 1.6') if thread else '')


def button(x, y, r, col):
    h = ''.join(f'<circle cx="{x + a * r * .3:.1f}" cy="{y + b * r * .3:.1f}" r="{r * .15:.2f}" fill="#2a1a12"/>' for a in (-1, 1) for b in (-1, 1))
    return (f'<g filter="url(#fss)"><circle cx="{x}" cy="{y}" r="{r}" fill="{col}"/></g><circle cx="{x}" cy="{y}" r="{r}" fill="url(#ball)"/><circle cx="{x}" cy="{y}" r="{r * .7}" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="{r * .13}"/>{h}'
            f'<path d="M{x - r * .3} {y - r * .3}L{x + r * .3} {y + r * .3}M{x + r * .3} {y - r * .3}L{x - r * .3} {y + r * .3}" stroke="{CREAM}" stroke-width="{r * .14}"/>')


def ball(x, y, r, col, ry=None):
    ry = ry or r
    return f'<g filter="url(#fss)"><ellipse cx="{x}" cy="{y}" rx="{r}" ry="{ry}" fill="{col}"/></g><ellipse cx="{x}" cy="{y}" rx="{r}" ry="{ry}" fill="url(#ball)"/>'


def pom(x, y, r, col=CREAM):
    """Yarn pompom."""
    o = ''
    for i in range(int(r * 26)):
        a, q = rnd.uniform(0, math.tau), r * math.sqrt(rnd.random())
        L = rnd.uniform(.35, .6) * r
        b = a + rnd.uniform(-.7, .7)
        x0, y0 = x + math.cos(a) * q * .7, y + math.sin(a) * q * .7
        o += f'<path d="M{x0:.1f} {y0:.1f}l{math.cos(b) * L:.1f} {math.sin(b) * L:.1f}" stroke="{mix(col, rnd.choice(("#ffffff", "#8a6a55", "#ffffff", "#b59a86")), rnd.uniform(.1, .5))}" stroke-width=".8" stroke-linecap="round"/>'
    return f'<g filter="url(#fss)"><circle cx="{x}" cy="{y}" r="{r * .88}" fill="{mix(col, "#8a6a55", .22)}"/>{o}</g><circle cx="{x}" cy="{y}" r="{r}" fill="url(#ball)" opacity=".5"/>'


def wool(d, box, cx, col='#FFFDF6', dark='#C9B8A6', n=None, spread=.5, L=15, sh='fs'):
    """Fluffy combed wool: the shape filled with long wavy locks fanning out from cx."""
    x0, y0, x1, y1 = box
    c = uid('c')
    n = int((n or (x1 - x0) * (y1 - y0) / 9) * 2.6)
    S = []
    F = flatten(d) if 'L' not in d else None
    for _ in range(n):
        x, y = rnd.uniform(x0, x1), rnd.uniform(y0 - 6, y1)
        if F and not inside(F, x, y + L * .3):
            continue
        k = (x - cx) / ((x1 - x0) / 2)
        f = (y - y0) / (y1 - y0)
        a = math.pi / 2 - k * spread * (1 - 1.7 * f)
        l = rnd.uniform(.6, 1.2) * L
        w = rnd.uniform(-2.2, 2.2)
        ex, ey = x + math.cos(a) * l, y + math.sin(a) * l
        S.append((y, f'<path d="M{x:.1f} {y:.1f}Q{(x + ex) / 2 + w:.1f} {(y + ey) / 2:.1f} {ex:.1f} {ey:.1f}" stroke="{mix(col, dark, rnd.choice((0, 0, 0, .12, .3, .6, .9)))}" stroke-width="{rnd.uniform(.5, 1.25):.1f}"/>'))
    S = ''.join(s for _, s in sorted(S))
    clip = f'clip-path="url(#{c})"'
    return (f'<clipPath id="{c}"><path d="{d}"/></clipPath><g filter="url(#{sh})"><g filter="url(#fluff)"><path d="{d}" fill="{mix(col, dark, .25)}"/>'
            f'<g {"" if F else clip} fill="none" stroke-linecap="round">{S}</g></g></g>')


def bg_edge(col, thread):
    d = rrect(0, 0, 200, 300, 13)
    return (f'<rect width="200" height="300" fill="{col}"/><path d="{d}" fill="none" stroke="{thread}" stroke-width="11" stroke-dasharray="1.2 7.1"/><path d="{d}" fill="none" stroke="{thread}" stroke-width="3"/>')


def card(art, col=CREAM, thread='#C9B28E', top=''):
    f = fibre_uri()
    return (f'<defs>{DEFS}<clipPath id="cc"><rect width="200" height="300" rx="13"/></clipPath></defs><g clip-path="url(#cc)"><g style="isolation:isolate"><g filter="url(#fuzz)">{bg_edge(col, thread)}{art}</g>'
            f'<image href="{f}" width="200" height="300" preserveAspectRatio="none" style="mix-blend-mode:soft-light" opacity=".62"/></g>{top}</g>')


def paint(L, look, extra=None, skip=()):
    """look: name or role -> (colour, thread) ; extra: name -> svg drawn right after that piece."""
    extra = extra or {}
    o = ''
    for n, r, d in L:
        if n in skip:
            o += extra.get(n, '')
            continue
        c = look.get(n, look.get(r))
        o += piece(d, *(c if isinstance(c, tuple) else (c,))) + extra.get(n, '')
    return o


# ===== suits =====


def suit_svg(k, x, y, s, rot=0, small=False):
    c, S = SC[k], suit(k)
    t = None if small else CREAM
    main = S[0][2]
    kw = dict(k=2.1 if not small else 1.5, sh='fss')
    if k == 'horse':
        e = (f'<circle cx="21" cy="26" r="{3.6 if small else 3}" fill="{CREAM}"/>' + (ht(72, 57, 18, CREAM) if small else ht(74, 56, 17, GOLD) + piece(cr('45,36! 62,36! 64,50 60,70 52,72 46,58'), NAVY, None, 1, 'fss') + run('M51 42L55 67', CREAM, 2, '4 4') + run('M39 12Q52 22 58 34', GOLD, 3, '4 4')))
        o = piece(main, c, t, tick=2.6, gap=5, **kw) + e
    elif k == 'tree':
        e = (f'<g fill="{CREAM}">' + ''.join(f'<circle cx="{a}" cy="{b}" r="5"/>' for a, b in ((50, 40), (38, 70), (62, 70))) + '</g>') if small else ball(50, 26, 4.4, RED) + ball(40, 48, 4.6, GOLD) + ball(61, 50, 4.6, RED) + ball(32, 75, 4.8, RED) + ball(51, 72, 4.8, GOLD) + ball(70, 76, 4.8, CREAM)
        o = piece(main, c, t, tick=2.4, gap=5, **kw) + e
    elif k == 'mitten':
        o = piece(main, c, t, tick=2.6, gap=5, **kw) + piece(S[1][2], c if small else CREAM, None, 2, 'fss')
        o += ''.join(solid(f'M{a} 78V94', CREAM if small else '#8FA6CF', 3.4 if small else 2.4) for a in ((34, 48, 62) if small else (28, 38, 48, 58, 68))) + (ht(47, 40, 24, CREAM) if small else fl(47, 38, 17, CREAM, 2.6))
    else:
        o = piece(tube('41,14 43,3 57,3 59,14', [6, 6, 6]), mix(c, '#3a1a08', .3), None, 1, 'fss') + ball(50, 88, 11, mix(c, '#3a1a08', .3))
        o += piece(main, c, t, tick=2.6, gap=5, **kw)
        if small:
            o += piece(cr('19,62! 50,68 81,62! 85,72! 50,78 15,72!'), CREAM, None, 1, 'fss')
        else:
            o += piece(cr('20,60! 50,66 80,60! 84,71! 50,77 16,71!'), RED, None, 1, 'fss') + run('M22 66Q50 73 78 66', CREAM, 2, '4 4') + fl(50, 40, 14, CREAM, 2.4)
    return f'<g transform="translate({x} {y}) rotate({rot}) scale({s / 100}) translate(-50 -50)">{o}</g>'


def index(k, r):
    one = lambda: suit_svg(k, 22.5, 64, 31, small=True)
    t = RN.get(r, str(r))
    tx = f'<text x="22.5" y="41" font-family="Nunito" font-weight="900" font-size="{31 if r == 10 else 36}" text-anchor="middle" letter-spacing="{-2.2 if r == 10 else 0}" fill="{IDX[k]}">{t}</text>'
    return one() + f'<g transform="rotate(180 100 150)">{one()}</g>', tx + f'<g transform="rotate(180 100 150)">{tx}</g>'


def number(k, r):
    a, t = index(k, r)
    a += ''.join(suit_svg(k, 68 + 64 * x, 52 + 196 * y, 44, 180 if y > .5 else 0) for x, y in PIPS[r])
    return card(a, top=t)


def ace(k):
    a, t = index(k, 14)
    ring = ''.join(fl(100 + 74 * math.cos(q), 150 + 74 * math.sin(q), 7, SC[k], 1.3) for q in (math.tau * (i + .5) / 6 for i in range(6)))
    return card(a + ring + suit_svg(k, 100, 150, 104), top=t)


def label(t, col):
    return f'<text x="100" y="281" font-family="Sniglet" font-weight="800" font-size="23" text-anchor="middle" fill="{col}">{t}</text>'


def eyes(xs, y, r=3.4):
    return ''.join(f'<g filter="url(#fss)"><circle cx="{x}" cy="{y}" r="{r}" fill="#1c1414"/></g><circle cx="{x - r * .3}" cy="{y - r * .35}" r="{r * .32}" fill="#fff"/>' for x in xs)


def cheek(x, y, r):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="#E8685F" opacity=".5"/>'


# ===== specials =====


def dog_card():
    F = '#C56A2C'
    T = DOGT
    look = dict(fur=(F, '#F6DDB8'), fur2=(mix(F, '#3a1a08', .35), None), light=(CREAM, None), hat=(RED, CREAM), earL=(F, None), earR=(F, None))
    D = dict((n, d) for n, _, d in dog())
    ex = dict(tail=run(cr(T, False), '#F6DDB8', 1.2, '4 3.4'), earL=piece(cr('38,112! 38,90 37,86! 46,96 52,104!'), '#F0B9A0', None, .6, 'fss'), earR=piece(cr('100,112! 100,90 101,86! 92,96 86,104!'), '#F0B9A0', None, .6, 'fss'),
              body=ht(148, 180, 19, RED, CREAM) + run('M80 236V243M88 236V243M147 237V243M155 237V243', '#5a2c10', 1.2, 'none'),
              bib=wool(D['bib'], (34, 142, 104, 204), 69, sh='fss', n=420),
              mask=eyes((55, 83), 133, 4) + cheek(50, 146, 4.5) + cheek(88, 146, 4.5) + piece(cr('61,143! 69,140 77,143! 75,150 69,154 63,150'), '#1c1414', None, .5, 'fss') + solid('M69 153V157M69 157Q63 163 57 158M69 157Q75 163 81 158', '#3a2015', 1.4)
              + piece(cr('65,161! 69,160 73,161! 73,168 69,171 65,168'), '#E3606A', None, .4, 'fss'),
              hat=fl(67, 80, 9, CREAM, 1.2), brim=wool(D['brim'], (38, 92, 100, 114), 69, sh='fss', L=6, n=260), pom=pom(107, 56, 9))
    a = f'<g transform="translate(-1 -2)">{paint(dog(), look, ex, ("bib", "brim", "pom"))}</g>'
    return card(''.join(fl(x, y, r, '#fff', 1.2) for x, y, r in ((30, 38, 9), (160, 52, 10))) + a, '#A9CBD9', '#EAF3F5', label('Dog', '#17364F'))


def phoenix_card():
    S1, S2, BR = '#EDC05A', '#CF9A34', '#8A5A1A'
    w = [flames_wing(1), flames_wing(-1)]
    o = ''
    vr = 'M130 150Q150 124 162 92M138 154Q156 138 169 114M122 146Q136 112 146 78'
    for i, (a, b) in enumerate(w):
        o += piece(a[2], '#DB3A20', '#FFC75A') + piece(b[2], '#F79A1F', None) + (f'<g transform="translate(200 0) scale(-1 1)">' if i else '<g>') + run(vr, '#FFE7A0', 1.2) + '</g>'
    H1 = '70,103 82,76 108,62 134,74 138,98 122,108 112,97'
    def bands(p, ws, n, a=.1, b=.92):
        q = ''
        for i in range(n):
            x, y, nx, ny, wd = at(p, ws, a + (b - a) * i / (n - 1))
            q += f'M{x + nx * wd / 2:.1f} {y + ny * wd / 2:.1f}L{x - nx * wd / 2 + ny * 3:.1f} {y - ny * wd / 2 - nx * 3:.1f}'
        return solid(q, '#C42A25', 1.9)
    lg = lambda x: run(f'M{x + 5} 182V238M{x + 10} 182V238', BR, .9)
    rb = lambda d: piece(d, RED, None, .5, 'fss')
    look = dict(straw=(S1, BR), straw2=(S2, None), head=(S1, None), neck=(S1, None), legF=(S1, None), legB=(S1, None), horn=(S1, None))
    ex = dict(legF=lg(72) + rb(rrect(70, 197, 19, 8, 2)), legB=lg(130) + rb(rrect(128, 197, 19, 8, 2)), legF2=lg(90), legB2=lg(116),
              body=run('M76 158H98M122 158H142M76 166H96M124 166H143M76 174H97M123 174H143M80 182H100M120 182H140', BR, 1) + rb(cr('101,149! 118,149! 119,187! 101,187!')) + ht(110, 168, 13, GOLD, CREAM),
              neck=run('M65 118L77 152M72 112L84 150', BR, 1) + rb(cr('62,150! 92,141! 95,151! 65,162!')) + ball(79, 158, 6, GOLD) + solid('M77 159L81 159M79 159V163', '#6a3d08', 1.2),
              beard=run('M46 134L48 156M52 134L51 148', BR, .9), horn=bands(H1, [15, 14, 13, 11, 9, 7, 3], 8), head=eyes((60,), 111, 3.2) + run('M32 128Q40 130 48 126', BR, 1.1) + run('M50 104L42 112', BR, .9), tail=run('M146 150L158 144M147 156L158 152', BR, .9))
    o += f'<g transform="{GROT}">{paint(goat(), look, ex)}</g>'
    e, f = base_fire()
    for (n, _, d), (_, _, i) in zip(e, f):
        o += piece(d, '#DB3A20', '#FFC75A', .8) + piece(i, '#F9B32A', None, .5, 'fss')
    return card(f'<g transform="translate(0 -1)">{o}</g>', '#F6D9BE', '#C98B62', label('Phoenix', '#A3241A'))


def dragon_art(flip_wing=False):
    G = '#2B8A4B'
    look = dict(scale=(G, '#CDE8A8'), wing=(RED, '#FFC75A'), gold=(GOLD, None), spikes=(GOLD, None), tip=(RED, None), ear=(G, None), horn=(GOLD, None))
    def arcs(a, b, n):
        o = ''
        for i in range(n):
            x, y, nx, ny, wd = at(DT, DW, a + (b - a) * i / (n - 1))
            r = wd / 2 * .5
            o += f'M{x + nx * r:.1f} {y + ny * r:.1f}Q{x - ny * r * 1.3:.1f} {y + nx * r * 1.3:.1f} {x - nx * r:.1f} {y - ny * r:.1f}'
        return solid(o, '#CDE8A8', 1.2)
    lt = ''
    for P, B in lights():
        lt += solid(cr(P, False), '#2a1a12', 1.1) + ''.join(f'<circle cx="{x:.1f}" cy="{y + 2:.1f}" r="7" fill="#FFE98A" opacity=".22"/>' + ball(x, y + 2, 3.6, ['#FFD02E', '#F0503C', '#FFF6DC'][i], 4.4) for i, (x, y) in enumerate(B))
    ex = dict(wing=run('M128 50Q132 110 116 150M176 46Q142 82 120 150M184 97Q150 108 124 156M168 137Q144 142 126 160', '#FFC75A', 1.2),
              coil=arcs(.48, .55, 3) + arcs(.65, .79, 4), tail=arcs(.85, .95, 3), front=arcs(.08, .09, 1 + 1) + arcs(.19, .23, 2) + arcs(.32, .37, 2), leg=ht(74, 189, 12, GOLD, CREAM),
              jaw=piece(cr('74,102! 54,100 36,94 22,102 12,98! 16,110 28,110 40,101 56,106 74,108!'), '#E8504A', None, .5, 'fss'),
              head=f'<path d="{cr("64,80! 74,70 86,76! 76,84")}" fill="#FFF3C0"/><ellipse cx="75" cy="77.5" rx="2.4" ry="4.6" fill="#1c1414"/>' + solid('M62 73Q74 63 88 71', '#124425', 2.2) + ball(25, 68, 2.6, '#124425') + run('M44 77Q54 80 60 76', '#CDE8A8', 1.1),
              ear=run('M100 95L112 88', '#CDE8A8', 1), front_=lt)
    ex['leg'] += lt
    layers = dragon()
    if not flip_wing:
        return paint(layers, look, ex)
    # Wing down: the same wing mirrored below the shoulder, over the body.
    wing = f'<g transform="translate(0 306) scale(1 -1)">{paint(layers[:1], look, ex)}</g>'
    return paint(layers[1:], look, ex) + wing


def dragon_card():
    return card(f'<g transform="translate(-1 -1)">{dragon_art()}</g>', '#D9E3C4', '#8FA873', label('Dragon', '#125A30'))


def nose(x, y, r=12, ry=10):
    return ball(x, y, r, '#EFA987', ry)


def mahjong_card():
    D = dict((n, d) for n, _, d in mahjong())
    look = dict(boot=('#5A3B28', None), coat=('#5C7383', CREAM), cream=('#FFF0C4', None), wood=('#A5662F', '#F6DDB8'), mit=(GREEN, None), hat=(RED, CREAM), butter=(GOLD, None))
    ex = dict(beard=wool(D['beard'], (60, 126, 140, 196), 100), nose=nose(100, 147, 13, 11), pom=pom(148, 93, 10), hat=ht(95, 98, 22, CREAM, RED) + fl(76, 116, 7, CREAM) + fl(116, 112, 7, CREAM) + fl(98, 66, 7, CREAM),
              bowl=run('M68 212Q100 221 132 212', '#F6DDB8', 1.3) + ht(100, 221, 7, RED), porridge=''.join(f'<circle cx="{x}" cy="{y}" r=".9" fill="#A8683A"/>' for x, y in ((80, 192), (86, 197), (116, 190), (122, 195), (109, 199), (92, 189.0))),
              butter='')
    t = f'<text x="21.5" y="41" font-family="Nunito" font-weight="900" font-size="37" text-anchor="middle" fill="#A81C26">1</text>'
    return card(fl(168, 46, 10, '#fff', 1.4) + fl(30, 176, 8, '#fff', 1.3) + fl(180, 236, 7, '#fff', 1.2) + fl(40, 96, 7, '#fff', 1.2) + f'<g transform="translate(0 14)">{paint(mahjong(), look, ex, ("beard", "nose", "pom"))}</g>', '#EBC98F', '#B98A45', t)


# ===== courts =====


def zig(x, y, w, h, n=20, a=2.6):
    P = []
    m = round(n * h / w)
    for i in range(n):
        P += [x + w * i / n, y, x + w * (i + .5) / n, y - a]
    for i in range(m):
        P += [x + w, y + h * i / m, x + w + a, y + h * (i + .5) / m]
    for i in range(n):
        P += [x + w - w * i / n, y + h, x + w - w * (i + .5) / n, y + h + a]
    for i in range(m):
        P += [x, y + h - h * i / m, x - a, y + h - h * (i + .5) / m]
    return poly(*P)


def court(k, r):
    s = SC[k]
    K = '#4A2F26'
    if r == 11:
        D = dict((n, d) for n, _, d in jack())
        look = dict(sock=(CREAM, None), boot=(K, None), suit=(s, CREAM), mit=(CREAM, None), hair=(GOLD, None), skin=(SKIN, None), trim=(CREAM, None), hat=(s, CREAM), iron=('#33302E', None), glow=('#FFD54A', None), armR=(s, None))
        ex = dict(legs=solid('M80 214H96M80 222H96M80 230H96M104 214H120M104 222H120M104 230H120', s, 2.4), hair='', face=eyes((90, 110), 137, 3) + cheek(84, 144, 5) + cheek(116, 144, 5) + ball(100, 142, 4.5, '#EFA987', 3.6) + solid('M94 149Q100 153 106 149', '#7a3020', 1.4),
                  body=button(93, 196, 4.2, GOLD) + button(93, 209, 4.2, GOLD), hat=fl(100, 84, 11, CREAM, 1.3), brim=wool(D['brim'], (62, 108, 138, 130), 100, sh='fss', L=6, n=300), pom=pom(66, 88, 8),
                  scarf=solid('M104 184H116M104 180H115', s, 1.4), lantern=f'<path d="{cr("142,175! 147,186 142,193 137,186")}" fill="#F0702A"/><path d="{cr("142,182! 144.5,188 142,192 139.5,188")}" fill="#FFF3B0"/>')
        ex['armR'] = '<circle cx="142" cy="184" r="24" fill="#FFF2A8" opacity=".35" filter="url(#b1)"/><circle cx="142" cy="184" r="17" fill="#FFF2A8" opacity=".55" filter="url(#b1)"/>'
        g = '<g transform="translate(-4 0)">' + paint(jack(), look, ex, ('brim', 'pom')) + '</g>'
    elif r == 12:
        look = dict(hair=(GOLD, None), white=('#FFFBF0', None), gown=('#FFFBF0', '#D9C8B0'), suit=(s, None), red=(RED, None), skin=(SKIN, None), candle=('#FFFBF0', None, .35, 'fss'), flame=('#FFC52E', None), green=(GREEN, None))
        hs = ''.join(solid(f'M{100 + q * 27} 128Q{100 + q * 29} 160 {100 + q * 32} 194M{100 + q * 31} 140Q{100 + q * 34} 170 {100 + q * 37} 192', '#A86F10', 1) for q in (1, -1))
        glow = ''.join(f'<circle cx="{x}" cy="{y}" r="9" fill="#FFF2A8" opacity=".5" filter="url(#b1)"/>' for x, y in ((76, 70), (88, 64), (100, 61), (112, 64), (124, 70)))
        ex = dict(hair=hs + glow, face=solid('M87 126Q91 130 95 126M105 126Q109 130 113 126', '#3a2015', 1.5) + cheek(84, 134, 4.4) + cheek(116, 134, 4.4) + solid('M95 137Q100 141 105 137', '#C0303A', 1.6),
                  gown=fl(80, 216, 8, s, 1.2) + fl(127, 216, 8, s, 1.2), hem=run('M60 245Q100 250 140 245', CREAM, 1.5), sash=run('M78 188Q100 194 122 188', CREAM, 1), collar=run('M88 152Q100 158 112 152', CREAM, 1),
                  wreath=''.join(ball(x, y, 2.4, RED) for x, y in ((82, 105), (94, 102.0), (106, 102), (118, 105))) + run('M78 109L82 103M88 106L90 100M98 104L100 98M110 106L112 100', '#9FD08A', .9, 'none'))
        g = paint(queen(), look, ex)
    else:
        D = dict((n, d) for n, _, d in king())
        look = dict(boot=(K, None), suit=(s, CREAM), mit=(K, None), hat=(s, CREAM), gold=('#FFC628', '#A86F10'))
        ex = dict(fur=wool(D['fur'], (48, 232, 152, 254), 100, sh='fss', L=7, n=380), beard=wool(D['beard'], (56, 122, 144, 240), 100), stL=wool(D['stL'], (58, 142, 102, 170), 100, sh='fss', L=9, spread=1.3, n=260), stR=wool(D['stR'], (98, 142, 142, 170), 100, sh='fss', L=9, spread=1.3, n=260),
                  nose=nose(100, 145, 13, 11), pom=pom(142, 84, 9), hat=fl(97, 66, 10, CREAM, 1.3), crown=ball(100, 114, 5, RED) + ball(74, 115, 4.4, '#2FA2C8') + ball(126, 115, 4.4, '#2FA2C8') + ball(87, 117, 2.4, CREAM) + ball(113, 117, 2.4, CREAM))
        g = paint([l for l in king() if l[0] != 'boots'], look, ex, ('fur', 'beard', 'stL', 'stR', 'nose', 'pom'))
    p = piece(zig(43, 35, 114, 230), PANEL[r], None) + run(rrect(47, 39, 106, 222, 2), '#fff', 1.2, '4 3')
    snow = piece(cr('43,251! 70,245 100,249 130,244 157,250! 157,265! 43,265!'), '#FFFDF6', None, .6, 'fss')
    f = ''.join(fl(x, y, q, '#fff', 1.1) for x, y, q in ((57, 54, 6), (146, 56, 6), (54, 112, 4.5), (148, 122, 4.5)))
    a, t = index(k, r)
    return card(a + p + f + snow + g, top=t)


# ===== the back =====


def gnome(hatc, coat, flop, deco, beard='#FFFDF6', dark='#C9B8A6', thread=CREAM):
    h, tip = hat(100, 146, 98, 104, flop)
    bd = cr('62,140! 54,168 60,196 74,214 88,224 100,236! 112,224 126,214 140,196 146,168 138,140!')
    o = piece(cr('62,236 88,234 96,240 96,252! 54,252! 54,244'), '#4A2F26', None) + piece(cr('138,236 112,234 104,240 104,252! 146,252! 146,244'), '#4A2F26', None)
    o += piece(cr('58,140! 46,176 40,214 44,242! 156,242! 160,214 154,176 142,140!'), coat, thread)
    o += wool(bd, (54, 134, 146, 236), 100, beard, dark)
    o += piece(h, hatc, thread) + deco + piece(tube('52,143 100,133 148,143', [11, 12, 11]), mix(hatc, '#000000', .22), None, .8) + run('M54 142Q100 129 146 142', thread, 1.3)
    return o + nose(100, 152, 14, 12) + pom(tip[0], tip[1] + 5, 10, CREAM)


def back():
    N = '#27435E'
    def tree(x, y, w, h, c):
        P = [(0, -1), (.42, -.62), (.24, -.62), (.72, -.3), (.42, -.3), (1, 0)]
        Q = [(x + a * w / 2, y + b * h, True) for a, b in P] + [(x - a * w / 2, y + b * h, True) for a, b in P[:0:-1]]
        return piece(cr(Q), c, '#BFE0A8', .8)
    snow1 = piece(cr('-5,226! 30,214 70,222 110,212 150,220 205,210! 205,310! -5,310!'), '#DCE8EE', None)
    snow2 = piece(cr('-5,262! 40,254 90,262 140,252 205,260! 205,310! -5,310!'), '#FFFDF6', None) + run('M12 282Q60 272 100 280T188 276', '#A9C4D2', 1.2)
    st = ''.join(fl(x, y, r, '#fff', 1.2) for x, y, r in ((28, 34, 9), (62, 24, 6), (172, 30, 8), (24, 78, 6), (178, 88, 7)))
    big = gnome(RED, '#6E8797', 1, ht(94, 106, 27, CREAM, RED) + fl(70, 124, 7, CREAM) + fl(122, 122, 7, CREAM) + fl(96, 74, 8, CREAM))
    left = gnome('#2E7D4F', '#A33A32', -1, fl(100, 98, 20, CREAM, 2.2), '#E9D9BE', '#A98C66')
    right = gnome(GOLD, '#2F6E63', 1, ''.join(ball(x, y, 6, RED) for x, y in ((80, 118), (106, 112), (96, 84))), '#D6CFCB', '#8E8580')
    a = (st + tree(22, 226, 44, 122, '#2E7050') + tree(180, 226, 46, 130, '#2E7050') + tree(50, 200, 26, 74, '#3F8A62') + snow1
         + f'<g transform="translate(-10 118) scale(.56)">{left}</g><g transform="translate(98 118) scale(.56)">{right}</g>'
         + f'<g transform="translate(14 48) scale(.86)">{big}</g>' + snow2)
    return card(a, N, CREAM)


# ===== Dog dash and Dragon flight sprites (facing right, two frames) =====
FUR = '#C56A2C'
FUR_DK = mix(FUR, '#3a1a08', .35)
FUR_LT = '#F6DDB8'


def dog_head(asleep=False):
    """The Dog card's head, facing the viewer, centred near (69, 130)."""
    D = {n: d for n, _, d in dog()}
    o = piece(D['earL'], FUR) + piece(cr('38,112! 38,90 37,86! 46,96 52,104!'), '#F0B9A0', None, .6, 'fss')
    o += piece(D['earR'], FUR) + piece(cr('100,112! 100,90 101,86! 92,96 86,104!'), '#F0B9A0', None, .6, 'fss')
    o += piece(D['head'], FUR, FUR_LT) + piece(D['mask'], CREAM)
    o += solid('M50 134Q55 139 60 134M78 134Q83 139 88 134', '#1c1414', 2.4) if asleep else eyes((55, 83), 133, 4.6)
    o += cheek(50, 146, 4.5) + cheek(88, 146, 4.5) + piece(cr('61,143! 69,140 77,143! 75,150 69,154 63,150'), '#1c1414', None, .5, 'fss')
    o += solid('M69 153V157M69 157Q63 163 57 158M69 157Q75 163 81 158', '#3a2015', 1.8)
    if not asleep:
        o += piece(cr('65,161! 69,160 73,161! 73,168 69,171 65,168'), '#E3606A', None, .4, 'fss')
    return o + dog_hat(D)


def dog_hat(D):
    return piece(D['hat'], RED, CREAM) + fl(67, 80, 9, CREAM, 1.4) + wool(D['brim'], (38, 92, 100, 114), 69, sh='fss', L=6, n=260) + pom(107, 56, 9)


def dog_run(stretch):
    """Mid-gallop: legs flung out, then gathered under the body."""
    near, far = ((('78,186 58,206 36,212', '152,184 172,206 192,214'), ('92,190 78,214 58,228', '140,190 158,216 176,230')) if stretch else
                 (('76,186 84,212 104,226', '154,184 148,212 126,224'), ('90,190 76,210 80,232', '142,190 158,208 152,232')))
    leg = lambda p, c, th=None: piece(tube(p, [24, 17, 13]), c, th)
    D = {n: d for n, _, d in dog()}
    o = ''.join(leg(p, FUR_DK) for p in far) + piece(D['tail'], FUR, FUR_LT)
    o += piece(cr('78,138 112,150 148,146 168,160 170,184 158,202 130,204 104,206 78,204 60,190 54,166 60,144'), FUR, FUR_LT)
    o += ''.join(leg(p, FUR, FUR_LT) for p in near) + ht(134, 176, 18, RED, CREAM)
    o += wool(D['bib'], (34, 142, 104, 204), 69, sh='fss', n=420) + dog_head()
    return f'<g transform="translate(202 {-41 if stretch else -35}) scale(-.92 .92)">{o}</g>'


def dog_back(a):
    """Trotting away: curled tail over the rump, ears and hat beyond it."""
    s = 7 if a else -7
    D = {n: d for n, _, d in dog()}
    o = piece(D['earL'], FUR, FUR_LT) + piece(D['earR'], FUR, FUR_LT) + piece(circ(69, 128, 35, 32), FUR, FUR_LT) + dog_hat(D)
    o = f'<g transform="translate(31 -44)">{o}</g>'
    o += piece(tube(f'{84},150 {82},172 {80 + s},{190 - max(0, s)}', [26, 20, 16]), FUR_DK) + piece(tube(f'{116},150 {118},172 {120 + s},{190 + min(0, s)}', [26, 20, 16]), FUR_DK)
    o += piece(circ(100, 136, 42, 36), FUR, FUR_LT)
    return o + piece(tube(f'{100},152 {128 + s},142 {130 + s},108 {102 + s},100 {90 + s},116', [12, 22, 24, 20, 9]), FUR, CREAM)


def dog_front(a):
    """Trotting toward you, one paw up."""
    up = (12, 0) if a else (0, 12)
    D = {n: d for n, _, d in dog()}
    o = piece(tube('128,134 156,118 158,86 138,78', [12, 20, 18, 8]), FUR, FUR_LT) + piece(circ(100, 142, 36, 34), FUR, FUR_LT)
    o += ''.join(piece(tube(f'{x},150 {x},170 {x},{190 - u}', [22, 18, 19]), FUR, FUR_LT) for x, u in zip((82, 118), up))
    o += f'<g transform="translate(31 -36)">{wool(D["bib"], (34, 142, 104, 204), 69, sh="fss", n=420)}{dog_head()}</g>'
    return f'<g transform="translate(0 {-4 if a else 2})">{o}</g>'


def dog_lie():
    """Curled up asleep, chin on paws."""
    o = piece(tube('150,164 186,160 184,128 158,126', [18, 28, 26, 10]), FUR, FUR_LT)
    o += piece(cr('66,150 96,118 140,112 170,132 176,166 164,184! 60,184! 54,168'), FUR, FUR_LT) + piece(cr('124,184! 122,160 142,146 164,158 168,184!'), FUR, FUR_LT)
    o += piece(tube('88,180 60,182 28,180', [18, 17, 16]), FUR, FUR_LT) + ht(118, 146, 16, RED, CREAM)
    z = ''.join(solid(f'M{x} {y}h{s}l{-s} {s}h{s}', CREAM, 2.6) for x, y, s in ((132, 78, 9), (150, 58, 12), (172, 32, 15)))
    return f'<g transform="translate(2 14) scale(.92)">{o}<g transform="translate(-4 14)">{dog_head(asleep=True)}</g>{z}</g>'


def dragon_fly(up):
    """The Dragon card's dragon in flight: the wing beats up, then down."""
    return f'<g transform="translate(183 {-16 if up else -22}) scale(-.78 .78)">{dragon_art(flip_wing=not up)}</g>'


# ===== Panel icons (plain vector: they are drawn at 32px) =====
def mini_back(x, y, rot=0, cx=20, cy=36):
    return (f'<g transform="rotate({rot} {cx} {cy})"><rect x="{x}" y="{y}" width="15" height="22" rx="2.5" fill="#27435E" stroke="{CREAM}" stroke-width="1.3"/>'
            f'<path d="M{x + 3} {y + 18}h9v-5h-9z" fill="#fff"/><path d="M{x + 2.6} {y + 13.4}Q{x + 5} {y + 4} {x + 7.5} {y + 3.4}Q{x + 10} {y + 4} {x + 12.4} {y + 13.4}z" fill="{RED}"/>'
            f'<circle cx="{x + 7.5}" cy="{y + 14}" r="1.7" fill="#EFA987"/></g>')


def table_deck():
    """Tricks-won icon: a squared deck lying on the table, seen from the front,
    so it reads flat and wide next to the hand icon's upright fan."""
    ink = '#1B2E40'
    return (f'<g stroke-linejoin="round"><rect x="6" y="18" width="28" height="13" rx="1.5" fill="{CREAM}" stroke="{ink}" stroke-width="1.4"/>'
            f'<path d="M6.8 22.5H33.2M6.8 26.8H33.2" stroke="{ink}" stroke-width="1" opacity=".55"/>'
            f'<path d="M10 9H30L34 18H6Z" fill="{RED}" stroke="{ink}" stroke-width="1.4"/>'
            f'<path d="M12 11H28L30.6 16H9.4Z" fill="none" stroke="{CREAM}" stroke-width="1" stroke-dasharray="2 1.4"/></g>')


# ===== Theme achievement badge (a felt patch, 200x200 units) =====
def badge():
    scallop = 'M' + ' '.join(f'{100 + (90 + 6 * math.cos(16 * a)) * math.cos(a):.1f} {100 + (90 + 6 * math.cos(16 * a)) * math.sin(a):.1f}' for a in (math.tau * i / 256 for i in range(256))) + 'Z'
    disc = circ(100, 100, 73)
    trees = ''.join(f'<g transform="translate({x} {y}) scale({s})">{piece(suit("tree")[0][2], c, "#BFE0A8", 1.6, "fss")}</g>' for x, y, s, c in ((29, 70, .5, '#2E7050'), (121, 70, .5, '#2E7050')))
    snow = piece(cr('10,152! 60,144 100,149 150,143 190,152! 190,200! 10,200!'), '#FFFDF6')
    flakes = ''.join(fl(x, y, r, '#fff', 1.6) for x, y, r in ((52, 58, 8), (150, 62, 8), (70, 38, 5), (134, 40, 5)))
    g = gnome(RED, '#6E8797', 1, ht(94, 106, 27, CREAM, RED) + fl(70, 124, 7, CREAM) + fl(122, 122, 7, CREAM))
    holly = ''.join(f'<g transform="rotate({r} 100 178)">{piece(cr("100,178! 112,168 118,172! 126,166 134,172! 142,172 148,178! 142,184 134,184! 126,190 118,184! 112,188"), GREEN, "#BFE0A8", .7, "fss")}</g>' for r in (-8, 188))
    berries = ball(94, 176, 6, GOLD) + ball(107, 176, 6, GOLD) + ball(100, 185, 6, GOLD)
    return (piece(scallop, RED, CREAM, 1.3) + f'<clipPath id="disc"><path d="{disc}"/></clipPath>' + piece(disc, '#27435E', None)
            + f'<g clip-path="url(#disc)">{flakes}{trees}{snow}<g transform="translate(22 6) scale(.78)">{g}</g></g>' + run(circ(100, 100, 73), GOLD, 2.4, '6 4') + holly + berries)


# ===== Table =====
def table():
    """Seamless matted wool in spruce green: strands wrap round the edges."""
    n, r = 360, random.Random(11)
    im = Image.new('RGB', (n, n), '#24503F')
    d = ImageDraw.Draw(im)
    for _ in range(9000):
        x, y, c = r.uniform(0, n), r.uniform(0, n), r.choice(('#1F4738', '#214B3B', '#285645', '#2B5A48', '#30604E'))
        s = hair(r, x, y, r.uniform(8, 22))
        for dx in (-n, 0, n):
            for dy in (-n, 0, n):
                d.line([(a + dx, b + dy) for a, b in s], fill=c, width=1)
    return im


# ===== Rendering =====
SHOT = """
const { chromium } = require('playwright');
const { jobs, dir } = JSON.parse(require('fs').readFileSync(process.argv[2]));
(async () => {
  const b = await chromium.launch();
  await Promise.all([1, 2, 3].map(async () => {
    const p = await (await b.newContext({ deviceScaleFactor: 4 })).newPage();
    for (let j; (j = jobs.shift());) {
      await p.setViewportSize({ width: j.w, height: j.h });
      await p.goto(`file://${dir}/${j.name}.html`);
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: `${dir}/${j.name}.png`, omitBackground: true, timeout: 180000 });
    }
  }));
  await b.close();
})();
"""


def font_css():
    face = lambda fam, w, file: f"@font-face{{font-family:'{fam}';font-weight:{w};src:url({data_uri(open(os.path.join(ROOT, 'node_modules', file), 'rb').read(), 'font/woff2')}) format('woff2')}}"
    return (face('Nunito', '200 1000', '@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2')
            + face('Sniglet', 800, '@fontsource/sniglet/files/sniglet-latin-800-normal.woff2'))


def shoot(pictures):
    """{name: (svg body, w, h)} -> {name: RGBA image at 4 px per unit}."""
    css = font_css()
    with tempfile.TemporaryDirectory() as tmp:
        for name, (body, w, h) in pictures.items():
            with open(f'{tmp}/{name}.html', 'w') as fh:
                fh.write(f'<!doctype html><meta charset="utf-8"><style>{css}body{{margin:0;background:transparent}}</style>'
                         f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" style="display:block">{body}</svg>')
        with open(f'{tmp}/jobs.json', 'w') as fh:
            json.dump({'dir': tmp, 'jobs': [{'name': n, 'w': w, 'h': h} for n, (_, w, h) in pictures.items()]}, fh)
        with open(f'{tmp}/shot.js', 'w') as fh:
            fh.write(SHOT)
        subprocess.run(['node', f'{tmp}/shot.js', f'{tmp}/jobs.json'], check=True)
        return {n: Image.open(f'{tmp}/{n}.png').convert('RGBA') for n in pictures}


def felted(im):
    """Blend the fibres over a picture with a transparent background."""
    rgb, tex = im.convert('RGB'), fibre().resize((900, 1350)).crop((0, 0, *im.size)).convert('RGB')
    out = Image.blend(rgb, ImageChops.soft_light(rgb, tex), .62).convert('RGBA')
    out.putalpha(im.getchannel('A'))
    return out


def webp(im, size, quality):
    buf = io.BytesIO()
    im.resize(size, Image.LANCZOS).save(buf, 'WEBP', quality=quality, method=6)
    return buf.getvalue()


def wrap(data, w, h):
    """An SVG holding a WebP, for the art whose .svg file name every theme shares."""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}"><image width="{w}" height="{h}" href="{data_uri(data, "image/webp")}"/></svg>\n').encode()


FACE_SUITS = {'jade': 'tree', 'swords': 'mitten', 'pagodas': 'bell', 'stars': 'horse'}
FACES = {'mah_jong': mahjong_card, 'dog': dog_card, 'phoenix': phoenix_card, 'dragon': dragon_card}
for _suit, _k in FACE_SUITS.items():
    for _r in range(2, 15):
        FACES[f'{_suit}_{str(RN.get(_r, _r)).lower()}'] = functools.partial(ace, _k) if _r == 14 else functools.partial(court if _r > 10 else number, _k, _r)
SPRITES = {
    'anim-doodle-run-1': lambda: dog_run(True), 'anim-doodle-run-2': lambda: dog_run(False),
    'anim-doodle-back-1': lambda: dog_back(True), 'anim-doodle-back-2': lambda: dog_back(False),
    'anim-doodle-front-1': lambda: dog_front(True), 'anim-doodle-front-2': lambda: dog_front(False),
    'anim-doodle-lie': dog_lie,
    'anim-dragon-fly-1': lambda: dragon_fly(True), 'anim-dragon-fly-2': lambda: dragon_fly(False),
}
ICONS = {
    'icon-hand': ''.join(mini_back(12.5, 9, r) for r in (-24, 0, 24)),
    'icon-tricks': table_deck(),
}
BADGE = 'gnome-sweet-gnome'


def main(cards_dir, badge_dir, only):
    os.makedirs(cards_dir, exist_ok=True)
    pictures = {}
    for name, draw in {**FACES, 'back': back, **SPRITES, BADGE: badge}.items():
        if only and name not in only:
            continue
        rnd.seed(name)  # each picture's loose wool is its own, whatever else is drawn
        square = name in SPRITES or name == BADGE
        pictures[name] = (f'<defs>{DEFS}</defs>{draw()}', 200, 200) if square else (draw(), W, H)
    files = {}
    for name, im in shoot(pictures).items():
        if name in FACES:
            files[f'{cards_dir}/{name}.webp'] = webp(im, (300, 450), 90)
        elif name == 'back':
            files[f'{cards_dir}/back.svg'] = wrap(webp(im, (240, 360), 88), W, H)
        else:
            data = wrap(webp(felted(im), (256, 256), 88), 200, 200)
            files[f'{badge_dir if name == BADGE else cards_dir}/{name}.svg'] = data
    if not only:
        for name, body in ICONS.items():
            files[f'{cards_dir}/{name}.svg'] = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="3 3 34 34">{body}</svg>\n'.encode()
        im = table()
        files[f'{cards_dir}/table.webp'] = webp(im, im.size, 80)
    for path, data in files.items():
        with open(path, 'wb') as fh:
            fh.write(data)
    print('wrote', len(files))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
