"""Pós-processamento: normaliza nomes, aplica correções manuais e gera products.json final."""
import json, re, difflib, sys, os
from collections import Counter

BADGES = ['PLA Básico', 'PLA Especial', 'PLA Básico Fosco', 'PLA Silk', 'PLA Silk c/ Glitter', 'PLA Silk Duocolor',
          'PLA Silk Tricolor', 'PLA Fosforescente', 'PLA Rainbow', 'PLA Silk Rainbow', 'PLA Fosco Rainbow', 'PLA Tom Pastel',
          'PLA Flex', 'PLA Fibra de Vidro 5%', 'PLA Fibra de Vidro 10%', 'PLA Básico Duocolor', 'PLA Matte',
          'PETG Básico', 'PETG Especial', 'PETG Básico Fosco', 'PETG Translúcido', 'PETG Fosforescente', 'PETG Rainbow',
          'PETG 3 kg', 'PETG 5 kg', 'ABS Básico', 'TPR 2.85', 'TPU', 'ASA']
CORES = '''Preto Preta Branco Branca Azul Vermelho Vermelha Verde Amarelo Laranja Rosa Roxo Cinza Prata Dourado Marrom Madeira Escuro
Escura Claro Clara Terra Militar Floresta Fosco Grafite Glitter com cor Transparente Natural Bronze Cobre Lavanda Skin Bebê Sakura
Ártico Fossil Nascer do Sol Bambu Café Marmore Ice Cream Deserto Carbono Fibra de Metálico Peacock Blue Dragon Fruit Gold Esverdeado
Púrpura Fuchsia Lago Tiffany Azure Rainbow Happy Dreamy Luminous Lemon Meringue Bleached Apricot Winsome Orchid White Jade Lilás Rose
Neon Limão Cool Grey Green Olive PCV Indoor Outdoor Crystal Pastel Tom Vidro'''.split()

def fuzzy_word(w):
    if len(w) <= 2 or '/' in w:
        return '/'.join(fuzzy_word(p) for p in w.split('/')) if '/' in w else w
    m = difflib.get_close_matches(w.lower(), [c.lower() for c in CORES], 1, 0.6)
    if not m: return None
    return next(c for c in CORES if c.lower() == m[0])

def badge_of(raw, mat):
    raw = re.sub(r'[€]', 'c', raw)
    best, score = None, 0
    for b in BADGES:
        if not b.startswith(mat): continue
        n = len(b.split())
        head = ' '.join(raw.split()[:n])
        sc = difflib.SequenceMatcher(None, head.lower(), b.lower()).ratio()
        if sc > score: best, score = b, sc
    return best if score >= 0.78 else None

def color_of(raw):
    words = []
    for w in raw.replace('/', ' / ').split():
        if w == '/': words.append('/'); continue
        m = difflib.get_close_matches(w.lower(), [c.lower() for c in CORES], 1, 0.72)
        if m:
            c = next(c for c in CORES if c.lower() == m[0])
            if not words or words[-1] != c: words.append(c)
    s = ' '.join(words).replace(' / ', '/').strip('/ ')
    s = re.sub(r'\b(Glitter|Rainbow)( \1)+', r'\1', s)
    return s

from ov3d import B as OVB, C as OVC, MAT
from ovgeral import O as OG, ADD, ORIGPAGE
def norm3d_page(items):
    for p in items:
        mat = MAT.get(p['code'][:6], 'PLA')
        p['_b'] = OVB.get(p['code']) or badge_of(p.get('badge_raw', ''), mat)
    found = Counter(p['_b'] for p in items if p['_b'])
    for p in items:
        mat = MAT.get(p['code'][:6], 'PLA')
        same = Counter(q['_b'] for q in items if q['_b'] and q['_b'].startswith(mat))
        default = same.most_common(1)[0][0] if same else {'TPR': 'TPR 2.85', 'TPU': 'TPU', 'ASA': 'ASA'}.get(mat, mat + ' Básico')
        b = p['_b'] or default
        c = OVC.get(p['code']) or color_of(p.get('color_raw', ''))
        p['name'] = f'Filamento {b} {c}'.strip()
        p['badge'], p['color'] = b, c
    for p in items: p.pop('_b', None)

def process(d, catalog):
    """d: produtos brutos de UM catálogo ('Geral' ou 'Filamentos 3D'). Devolve a lista final."""
    import copy
    if catalog.startswith('Filamentos'):
        pages = {}
        for p in d: pages.setdefault(p['page'], []).append(p)
        for its in pages.values(): norm3d_page(its)
    out = []
    for p in d:
        if not catalog.startswith('Filamentos'):
            n = p['name']
            n = re.sub(r'^(LO|O) ETIQUETA', 'ROLO ETIQUETA', n)
            n = re.sub(r'\s(Produzido|Perfurador de Metal com|Corpo de|Lâmina de aço|lâmina de aço|Ponta chanfrada|Tampa metálica|Cor da|Precisão|ns Apagador|Apagador para|mms|ua C|\[|,).*$', '', n)
            n = re.sub(r'\b(\d{2,3})9g/m²', r'\1g/m²', n)
            n = re.sub(r'\s(tamanho|Tamanho)\b.*$', '', n)
            n = re.sub(r'^ELETRÔNICA', 'CALCULADORA ELETRÔNICA', n)
            n = re.sub(r'^(PARA )?ANOTAÇÕES', 'BLOCO ADESIVO PARA ANOTAÇÕES', n)
            n = re.sub(r'- (\d+) - dígitos', r'- \1 dígitos', n)
            p['name'] = n.strip(' -')
            m = re.search(r'\d+mmx\d+m', p.get('variant', ''))
            if m: p['variant'] = m.group(0) + (' com brilho' if 'com brilho' in p['variant'] else ' sem brilho' if 'sem brilho' in p['variant'] else '')
            n = p['name']
            if sum(ch.isalpha() for ch in n) < 6 or re.search(r'CAIXA|^O\)|PRODUTO', n):
                mp = re.search(r'MP\s?\d{3,4}', p['text'])
                p['name'] = (p['cat'].title() + (' ' + mp.group(0) if mp else '')).strip()
            o = OG.get(p['code'])
            if o:
                if o.get('drop'): continue
                o = dict(o)
                # recorte manual só vale se o produto continua na mesma página da revisão
                if 'box' in o and ORIGPAGE.get(o.get('code', p['code'])) != p['page']: o.pop('box')
                p.update(o)
        out.append(p)
    if not catalog.startswith('Filamentos'):
        for a in ADD:
            if any(q['code'] == a['code'] for q in out): continue
            sib = [q for q in out if q['code'] in a['with'] and q['page'] == a['page']]
            if not sib: continue  # catálogo mudou: não chuta
            q = copy.deepcopy(sib[0]); q.update(dict(variant='', desc='', ean='', mark=None))
            q.update({k: v for k, v in a.items() if k != 'with'}); out.append(q)
    seen = set(); fin = []
    for p in out:
        if p['code'] in seen: continue
        seen.add(p['code']); fin.append(p)
    return fin
