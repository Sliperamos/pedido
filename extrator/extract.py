"""Extrai produtos dos catálogos Masterprint a partir das páginas renderizadas + OCR (tsv, escala 2x)."""
import csv, re, json, sys, glob, os, colorsys
import numpy as np
from PIL import Image

CODE_RE = re.compile(r'(?<![\d])([123]\d{8})(?![\d])')
EAN_RE = re.compile(r'(?<![\d])(7[89]\d{11})(?![\d])')
LABELS = set('''cod cód cód. cod. codigo código produto produto: barra barras unid unid. und und. caixa cx cx. inter master
pacote pacotes rolo rolos c c/ - | — – : blister imagens meramente ilustrativas'''.split())

def fixdigits(t):
    if sum(c.isdigit() for c in t) >= 6:
        return t.translate(str.maketrans({'O': '0', 'o': '0', 'D': '0', 'Q': '0', 'I': '1', 'l': '1', '|': '1', 'S': '5', 'B': '8'}))
    return t

def load_words(tsv, scale=0.5):
    out = []
    with open(tsv) as f:
        for r in csv.DictReader(f, delimiter='\t', quoting=csv.QUOTE_NONE):
            t = (r.get('text') or '').strip()
            if not t or r['level'] != '5':
                continue
            try:
                conf = float(r['conf'])
            except Exception:
                conf = 0
            x, y, w, h = (int(r[k]) * scale for k in ('left', 'top', 'width', 'height'))
            out.append(dict(t=t, x=x, y=y, w=w, h=h, c=conf))
    return out

# ---------- segmentação ----------
def thin_lines(im, axis, min_frac):
    """posições de linhas finas (separadores) ao longo de axis (0=horizontais)."""
    a = im if axis == 0 else im.T
    up = np.roll(a, 4, 0); dn = np.roll(a, -4, 0)
    thin = (a < 238) & (up - a > 10) & (dn - a > 10)
    L = a.shape[1]
    res = []
    for y in range(a.shape[0]):
        r = thin[y]
        if r.sum() < L * min_frac:
            continue
        d = np.diff(np.concatenate([[0], r.astype(np.int8), [0]]))
        s = np.where(d == 1)[0]; e = np.where(d == -1)[0]
        if (e - s).max() >= L * min_frac:
            res.append(y)
    g = []
    for y in res:
        if g and y - g[-1][1] <= 3: g[-1][1] = y
        else: g.append([y, y])
    return [(a_ + b_) // 2 for a_, b_ in g]

def bands_of(im):
    H, W = im.shape
    top = int(H * 0.068)
    hl = [y for y in thin_lines(im, 0, 0.45) if y > top + 20 and y < H - 20]
    ys = [top] + hl + [H]
    bands = [[a, b] for a, b in zip(ys, ys[1:])]
    # junta faixas muito baixas (linhas de tabela) na anterior
    out = []
    for b in bands:
        if out and b[1] - b[0] < 90:
            out[-1][1] = b[1]
        else:
            out.append(b)
    if len(out) > 1 and out[0][1] - out[0][0] < 90:
        out[1][0] = out[0][0]; out.pop(0)
    return out

def vlines_in(im, y0, y1):
    sub = im[y0 + 6:y1 - 6]
    if sub.shape[0] < 60: return []
    W = im.shape[1]
    return [x for x in thin_lines(sub, 1, 0.85) if 60 < x < W - 60]

def lines_of(words):
    ws = sorted(words, key=lambda w: (w['y'], w['x']))
    lines = []
    for w in ws:
        cy = w['y'] + w['h'] / 2
        for L in lines:
            if abs(L['ytop'] - w['y']) < min(L['h'], w['h']) * 0.38 and abs(L['cy'] - cy) < min(L['h'], w['h']) * 0.4 and (w['x'] - L['x1'] < 70 and L['x0'] - (w['x'] + w['w']) < 70):
                L['w'].append(w); L['x0'] = min(L['x0'], w['x']); L['x1'] = max(L['x1'], w['x'] + w['w'])
                L['h'] = max(L['h'], w['h'])
                break
        else:
            lines.append(dict(w=[w], cy=cy, ytop=w['y'], h=w['h'], x0=w['x'], x1=w['x'] + w['w']))
    for L in lines:
        L['w'].sort(key=lambda w: w['x'])
        L['text'] = ' '.join(w['t'] for w in L['w'])
        L['y'] = min(w['y'] for w in L['w'])
    return sorted(lines, key=lambda L: (L['y'], L['x0']))

def inside(w, c):
    x0, y0, x1, y1 = c
    cx = w['x'] + w['w'] / 2; cy = w['y'] + w['h'] / 2
    return x0 <= cx < x1 and y0 <= cy < y1

BOGUS = re.compile(r'^(1789|1790|2789|2790|7898|7908|119|229|179|279|183|181)')
def find_codes(words):
    res = []
    for w in words:
        t = fixdigits(w['t'])
        for m in CODE_RE.finditer(t):
            if BOGUS.match(m.group(1)) and not m.group(1).startswith(('1210', '1010', '1020', '1030', '1040')): continue
            # posição aproximada do código dentro do token
            frac0 = m.start() / max(1, len(t)); frac1 = m.end() / max(1, len(t))
            res.append(dict(code=m.group(1), x=w['x'] + w['w'] * frac0, y=w['y'], w=w['w'] * (frac1 - frac0), h=w['h']))
    return res

def find_eans(words):
    res = []
    for w in words:
        t = fixdigits(w['t'])
        for m in EAN_RE.finditer(t):
            res.append(dict(ean=m.group(1), x=w['x'], y=w['y'], w=w['w'], h=w['h']))
    return res

def heading_groups(lines, c):
    """agrupamentos de títulos (linhas de fonte grande) no topo da faixa, por x."""
    x0, y0, x1, y1 = c
    top = [L for L in lines if L['y'] < y0 + (y1 - y0) * 0.16 and len(L['text']) > 3 and L['h'] >= 15]
    if not top: return []
    spans = sorted([(L['x0'], L['x1']) for L in top])
    g = []
    for a, b in spans:
        if g and a - g[-1][1] < 60: g[-1][1] = max(g[-1][1], b)
        else: g.append([a, b])
    return g

def split_band(band, lines, codes, vls, W):
    y0, y1 = band
    if vls:
        xs = [0] + vls + [W]
        return [(a, y0, b, y1) for a, b in zip(xs, xs[1:]) if b - a > 120]
    c = (0, y0, W, y1)
    hg = heading_groups(lines, c)
    bc = [k for k in codes if inside(k, c)]
    if len(hg) >= 2:
        # colunas pelos títulos, cortes nos pontos médios
        cuts = [0] + [int((hg[i][1] + hg[i + 1][0]) / 2) for i in range(len(hg) - 1)] + [W]
        # ajusta o 1º corte para começar no início do 1º título (margem)
        return [(a, y0, b, y1) for a, b in zip(cuts, cuts[1:])]
    return [c]

COLORS = [('Preto', (25, 25, 25)), ('Branco', (245, 245, 245)), ('Cinza', (128, 128, 128)), ('Vermelho', (210, 35, 40)),
          ('Azul', (30, 70, 180)), ('Azul claro', (80, 170, 230)), ('Verde', (30, 150, 60)), ('Amarelo', (245, 215, 30)),
          ('Laranja', (245, 130, 30)), ('Rosa', (240, 100, 170)), ('Roxo', (120, 60, 160)), ('Marrom', (120, 70, 40)),
          ('Ciano', (0, 170, 220)), ('Magenta', (220, 0, 130)), ('Lilás', (190, 150, 220)), ('Verde claro', (150, 220, 90))]

def swatch(rgb, k, cell):
    """cor de quadradinho à esquerda do código (tabelas por cor)."""
    x = int(k['x']); y = int(k['y'] + k['h'] / 2)
    best = None
    for dx in range(12, 110, 6):
        xa = x - dx
        if xa - 6 < cell[0]: break
        patch = rgb[y - 4:y + 5, xa - 6:xa + 1].reshape(-1, 3).astype(int)
        if patch.size == 0: continue
        m = patch.mean(0); sd = patch.std(0).mean()
        if sd > 18: continue
        r, g, b = m / 255
        hh, ll, ss = colorsys.rgb_to_hls(r, g, b)
        if ss > 0.35 and 0.12 < ll < 0.9 or ll < 0.16:
            best = m; break
    if best is None: return None
    return min(COLORS, key=lambda c: sum((best[i] - c[1][i]) ** 2 for i in range(3)))[0]

STOP = re.compile(r'^(tamanho|impress|secagem|para |rolo -|cor da|l[âa]mina|produzid|precis|[a-zà-ú])')
BAD = re.compile(r'masterprint|asterprin|terprint|segurança|seguranca|registro|compuls|c[óo0][dp]\.?\s*produto|c[óo]d\.? barra|caixa (inter|master)|imagens meramente|^cor$|^cor c', re.I)
def good_line(L):
    t = L['text']
    if BAD.search(t): return False
    letters = sum(ch.isalpha() for ch in t)
    conf = sum(w['c'] for w in L['w']) / len(L['w'])
    return conf >= 50 and letters >= 3 and letters >= 0.45 * len(t.replace(' ', ''))

import subprocess, tempfile
def ocr_block(crop, psm='6'):
    crop = crop.convert('L')
    crop = crop.resize((crop.width * 3, crop.height * 3), Image.LANCZOS)
    with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as f:
        crop.save(f.name)
        r = subprocess.run(['tesseract', f.name, '-', '-l', 'por', '--psm', psm], capture_output=True, text=True,
                           env={**os.environ, 'OMP_THREAD_LIMIT': '1'})
        os.unlink(f.name)
    return [l.strip() for l in r.stdout.splitlines() if l.strip()]

def reocr(img, bx):
    x0, y0, x1, y1 = bx
    m = 8
    ls = ocr_block(img.crop((max(0, x0 - m), max(0, y0 - m), min(img.width, x1 + m), min(img.height, y1 + m))))
    ls = [l for l in ls if sum(ch.isalpha() for ch in l) >= 2]
    t = clean(' '.join(ls))
    return t if len(t) >= 4 else ''

def clean(s):
    s = re.sub(r'\s+', ' ', s).strip(' -|—–:;,.')
    toks = s.split(' ')
    while toks and (len(toks[-1]) <= 2 and not re.fullmatch(r'\d+|[A-Z]\d?|x|X', toks[-1]) or re.fullmatch(r'[”"»«>’\'`*^~°º•]+.*', toks[-1])):
        toks.pop()
    while toks and re.fullmatch(r'[”"»«>’\'`*^~°º•)(\]\[]+', toks[0]):
        toks.pop(0)
    s = ' '.join(toks)
    s = re.sub(r'(\d{2,3})9/m\S*', r'\1g/m²', s)
    s = re.sub(r'(\d)\s?g/m\S*', r'\1g/m²', s, flags=re.I)
    return s

def is_noise(t):
    tl = t.lower().strip(' .:-|')
    if not tl or tl in LABELS: return True
    if re.fullmatch(r'[\d\W]+', tl) and len(re.sub(r'\D', '', tl)) >= 8: return True
    if len(tl) <= 1: return True
    return False

def page_title(words, H):
    ws = [w for w in words if w['y'] < H * 0.062 and w['x'] > 450 and w['h'] > 14]
    ws = [w for w in ws if not re.fullmatch(r'[\W\d]+', w['t'])]
    ls = lines_of(ws)
    return clean(' '.join(L['text'] for L in ls[:1])) if ls else ''

def hamming(a, b):
    return sum(x != y for x, y in zip(a, b))

def merge_codes(c2, c1, rescued):
    out = list(c2)
    for k in c1:
        same = [o for o in out if abs(o['y'] - k['y']) < 30 and abs(o['x'] - k['x']) < 120]
        if same:
            # as duas leituras discordam: guarda a outra como alternativa (6/8, 0/8… são confusões comuns)
            if same[0]['code'] != k['code'] and hamming(same[0]['code'], k['code']) <= 2: same[0]['alt'] = k['code']
            continue
        if any(o['code'] == k['code'] for o in out): continue
        out.append(k)
    for k in rescued:
        if any(-k['h'] * 2.5 < o['y'] - k['y'] < k['h'] * 2 and -80 < o['x'] - k['x'] < 340 for o in out): continue
        if any(hamming(o['code'], k['code']) < 3 for o in out): continue
        out.append(k)
    return out

def extract_page(png, tsv2, tsv1, rescued, catalog, page):
    img = Image.open(png).convert('RGB')
    rgb = np.asarray(img); im = np.asarray(img.convert('L')).astype(int)
    H, W = im.shape
    w2 = load_words(tsv2, 0.5); w1 = load_words(tsv1, 1)
    codes = merge_codes(find_codes(w2), find_codes(w1), rescued)
    if not codes: return []
    words = [w for w in w1 if w['c'] > 15]
    eans = find_eans(w2) + [e for e in find_eans(w1) if not any(abs(e['y'] - o['y']) < 20 and abs(e['x'] - o['x']) < 100 for o in find_eans(w2))]
    title = page_title(words, H)
    lines = lines_of([w for w in words if w['y'] > H * 0.065])
    cells = []
    for b in bands_of(im):
        cells += split_band(b, lines, codes, vlines_in(im, *b), W)
    prods = []
    for c in cells:
        ck = sorted([k for k in codes if inside(k, c)], key=lambda k: (round(k['y'] / 25), k['x']))
        if not ck: continue
        cl = [L for L in lines if inside(dict(x=L['x0'], y=L['y'], w=L['x1'] - L['x0'], h=L['h']), c)]
        textlines = [L for L in cl if not CODE_RE.search(fixdigits(L['text'])) and not EAN_RE.search(fixdigits(L['text']))
                     and not all(is_noise(w['t']) for w in L['w']) and good_line(L)]
        # título: linhas de fonte maior no topo
        name = ''; desc = ''; orig_name = ''; badge_raw = color_raw = ''
        if textlines:
            top = [L for L in textlines if L['y'] < c[1] + (c[3] - c[1]) * 0.45] or textlines
            hmax = max(L['h'] for L in top[:6])
            head = []
            for L in top:
                if head and STOP.match(L['text']): break
                if L['h'] >= hmax * 0.72 and len(head) < 3 and (not head or L['y'] - (head[-1]['y'] + head[-1]['h']) < hmax * 2.2):
                    head.append(L)
                elif head:
                    break
            name = clean(' '.join(L['text'] for L in head))
            orig_name = name
            if head:
                bx = (min(L['x0'] for L in head), min(L['y'] for L in head), max(L['x1'] for L in head), max(L['y'] + L['h'] for L in head))
                rn = reocr(img, bx)
                if rn: name = rn
            rest = [L for L in textlines if L not in head and L['y'] > (head[-1]['y'] if head else 0)][:2]
            desc = clean(' · '.join(L['text'] for L in rest))
        if catalog.startswith('Filamentos'):
            ls = ocr_block(img.crop((c[0], c[1], c[0] + int((c[2] - c[0]) * 0.5), c[1] + int((c[3] - c[1]) * 0.2))))
            ls = [clean(re.sub(r'[()\[\]{}|]', ' ', l)) for l in ls]
            ls = [l for l in ls if sum(ch.isalpha() for ch in l) >= 3 and not re.search(r'peso|l[íi]quido|master', l, re.I)]
            mat = re.sub(r'.*3D\s*-?\s*', '', title).strip() or 'Filamento'
            badge = ls[0] if ls else ''
            color = ' '.join(ls[1:3]) if len(ls) > 1 else ''
            if not re.search(r'PLA|PETG|ABS|TPR|TPU|ASA', badge, re.I):
                color = (badge + ' ' + color).strip(); badge = mat
            oc = re.sub(r'[()\[\]{}|]', ' ', orig_name)
            if oc and not re.search(r'PLA|PETG|ABS|TPR|TPU|ASA|FILAMENT', oc, re.I) and len(oc) >= 3:
                color = oc
            name = clean(f'Filamento {badge} {color}')
            badge_raw, color_raw = clean(badge), clean(color)
            desc = '1kg · 1,75mm' if '2.85' not in badge else '1kg · 2,85mm'
        alltext = clean(' '.join(L['text'] for L in cl))
        multi = len(ck) > 1
        for i, k in enumerate(ck):
            # EAN unidade: mesma linha à direita, senão logo abaixo
            same = [e for e in eans if inside(e, c) and abs(e['y'] - k['y']) < 25 and e['x'] > k['x']]
            below = [e for e in eans if inside(e, c) and 0 < e['y'] - k['y'] < 90 and abs(e['x'] - k['x']) < 260]
            ean = (min(same, key=lambda e: e['x']) if same else (min(below, key=lambda e: e['y']) if below else None))
            variant = ''
            if multi:
                sw = swatch(rgb, k, c)
                # texto perto do código (acima/abaixo), fora rótulos
                nxt = [o for o in ck if o is not k and abs(o['y'] - k['y']) < 40 and o['x'] > k['x']]
                xr = min([o['x'] for o in nxt] + [c[2]]) - 10
                xr = min(xr, k['x'] + 320)
                near = [w for w in words if inside(w, c) and k['x'] - 60 <= w['x'] < xr and -55 < (w['y'] - k['y']) < 45
                        and not is_noise(w['t']) and not CODE_RE.search(fixdigits(w['t'])) and not EAN_RE.search(fixdigits(w['t']))
                        and not any(w in L['w'] for L in (head if textlines else []))]
                near.sort(key=lambda w: (round(w['y'] / 18), w['x']))
                near = [w for w in near if sum(ch.isalpha() for ch in w['t']) >= 3 and w['c'] > 50
                        and not re.search(r'caixa|unid|^cor$|^c[óo]d|produto|barra|master|inter|^ean|nylon|medidas|blister', w['t'], re.I)]
                variant = sw if sw else clean(' '.join(w['t'] for w in near[:10]))
            prods.append(dict(code=k['code'], name=name or title, desc=desc, variant=variant, ean=ean['ean'] if ean else '',
                              cat=title, catalog=catalog, page=page,
                              alt=k.get('alt', ''), box=[int(c[0]), int(c[1]), int(c[2]), int(c[3])], mark=[int(k['x']), int(k['y']), int(k['w']), int(k['h'])],
                              size=[W, H], text=alltext, badge_raw=badge_raw, color_raw=color_raw))
    return prods



def resolve_dupes(raw):
    """Um mesmo código lido em dois lugares quase sempre é erro de OCR num deles.
    Se uma das ocorrências tem leitura alternativa ainda não usada, troca para ela. Depois remove repetidos."""
    from collections import Counter
    cnt = Counter(p['code'] for p in raw)
    used = set(cnt)
    for p in raw:
        a = p.get('alt')
        if cnt[p['code']] > 1 and a and a not in used:
            cnt[p['code']] -= 1; p['code'], p['alt'] = a, p['code']; used.add(a)
    seen, out = set(), []
    for p in raw:
        if p['code'] in seen: continue
        seen.add(p['code']); out.append(p)
    return out
