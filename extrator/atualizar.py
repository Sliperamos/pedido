"""Atualiza o catálogo do site a partir dos PDFs da Masterprint.

Uso:  python extrator/atualizar.py geral   (lê catalogo-geral/*.pdf)
      python extrator/atualizar.py 3d      (lê catalogo-3d/*.pdf)

Gera site/pages/<g|f>NN.jpg e atualiza site/catalogo.json.
Precisa de: tesseract (com idioma por), poppler (pdftoppm), Python com pillow, numpy, opencv-python-headless.
"""
import sys, os, re, json, glob, subprocess, tempfile, datetime
from multiprocessing import Pool
from PIL import Image

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, AQUI)
from extract import extract_page, load_words, find_codes  # noqa: E402
from rescue import rescue  # noqa: E402
from post import process  # noqa: E402

CATS = {
    'geral': dict(k='g', pasta='catalogo-geral', nome='Catálogo Geral', catalog='Geral'),
    '3d': dict(k='f', pasta='catalogo-3d', nome='Filamentos 3D', catalog='Filamentos 3D'),
}
ENV = {**os.environ, 'OMP_THREAD_LIMIT': '1'}


def pdf_mais_recente(pasta):
    pdfs = glob.glob(os.path.join(RAIZ, pasta, '*.pdf')) + glob.glob(os.path.join(RAIZ, pasta, '*.PDF'))
    if not pdfs:
        sys.exit(f'Nenhum PDF em {pasta}/')
    def quando(p):  # data do último commit do arquivo (no GitHub o mtime é sempre o do checkout)
        r = subprocess.run(['git', 'log', '-1', '--format=%ct', '--', p], capture_output=True, text=True, cwd=RAIZ)
        return int(r.stdout.strip() or os.path.getmtime(p))
    return max(pdfs, key=quando)


def ocr_pagina(png):
    base = png[:-4]
    subprocess.run(['tesseract', png, base + '_a', '-l', 'por', '--psm', '11', 'tsv'], env=ENV, capture_output=True)
    pre = base + '_pre.png'
    subprocess.run([sys.executable, os.path.join(AQUI, 'prep.py'), png, pre], env=ENV, check=True)
    subprocess.run(['tesseract', pre, base + '_b', '-l', 'por', '--psm', '11', 'tsv'], env=ENV, capture_output=True)
    os.unlink(pre)
    t1, t2 = base + '_a.tsv', base + '_b.tsv'
    have, found = rescue(png, [(t2, 0.5), (t1, 1)])
    hc = {k['code'] for k in have}
    return png, t2, t1, [f for f in found if f['code'] not in hc]


def main(qual):
    cfg = CATS[qual]
    pdf = pdf_mais_recente(cfg['pasta'])
    print(f'Lendo {os.path.relpath(pdf, RAIZ)}', flush=True)
    tmp = tempfile.mkdtemp()
    subprocess.run(['pdftoppm', '-scale-to-x', '1654', '-scale-to-y', '-1', '-png', pdf, os.path.join(tmp, 'p')], check=True)
    pngs = sorted(glob.glob(os.path.join(tmp, 'p-*.png')), key=lambda p: int(re.search(r'p-(\d+)', p).group(1)))
    print(f'{len(pngs)} páginas; OCR em {os.cpu_count()} núcleos…', flush=True)
    with Pool(os.cpu_count()) as pool:
        res = []
        for i, r in enumerate(pool.imap(ocr_pagina, pngs), 1):
            res.append(r)
            if i % 10 == 0 or i == len(pngs): print(f'  OCR {i}/{len(pngs)}', flush=True)
    raw, seen = [], set()
    for png, t2, t1, resc in res:
        n = int(re.search(r'p-(\d+)', png).group(1))
        for p in extract_page(png, t2, t1, resc, cfg['catalog'], n):
            if p['code'] in seen: continue
            seen.add(p['code']); raw.append(p)
    prods = process(raw, cfg['catalog'])

    site = os.path.join(RAIZ, 'site')
    cj = os.path.join(site, 'catalogo.json')
    data = json.load(open(cj, encoding='utf-8'))
    k = cfg['k']
    antes = {p['c']: p for p in data['products'] if p['k'] == k}
    novos = []
    for p in prods:
        it = dict(c=p['code'], n=p['name'], v=p.get('variant') or '', d=p.get('desc') or '', e=p.get('ean') or '', k=k, p=p['page'],
                  b=p['box'], m=(p['mark'][:4] if p.get('mark') else None), t=p.get('cat') or '', s=re.sub(r'\s+', ' ', p.get('text') or '')[:400])
        a = antes.get(it['c'])
        if a:  # mantém os nomes já revisados
            it['n'], it['v'], it['d'] = a['n'], a['v'] or it['v'], a['d'] or it['d']
        novos.append(it)

    # páginas
    os.makedirs(os.path.join(site, 'pages'), exist_ok=True)
    for f in glob.glob(os.path.join(site, 'pages', f'{k}*.jpg')): os.unlink(f)
    W = H = None
    for pg in sorted({p['p'] for p in novos}):
        im = Image.open(os.path.join(tmp, f'p-{pg:0{len(re.search(r"p-(\d+)", pngs[0]).group(1))}d}.png')).convert('RGB')
        W, H = im.size
        im = im.resize((1000, round(im.height * 1000 / im.width)), Image.LANCZOS)
        im.save(os.path.join(site, 'pages', f'{k}{pg:02d}.jpg'), quality=72, optimize=True, progressive=True)

    data['products'] = [p for p in data['products'] if p['k'] != k] + novos
    c = data['catalogs'].setdefault(k, {})
    c.update(name=cfg['nome'], w=W or c.get('w', 1654), h=H or c.get('h', 2166), img=f'pages/{k}{{p}}.jpg',
             updated=datetime.date.today().strftime('%d/%m/%Y'), file=os.path.basename(pdf))
    json.dump(data, open(cj, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

    entrou = [c for c in (p['c'] for p in novos) if c not in antes]
    saiu = [c for c in antes if c not in {p['c'] for p in novos}]
    resumo = f'{cfg["nome"]}: {len(novos)} produtos ({len(entrou)} novos, {len(saiu)} saíram)'
    print(resumo)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as f:
            f.write(f'### {resumo}\n\n')
            if entrou: f.write('**Novos:** ' + ', '.join(entrou[:200]) + '\n\n')
            if saiu: f.write('**Não aparecem mais:** ' + ', '.join(saiu[:200]) + '\n\n')


if __name__ == '__main__':
    for q in (sys.argv[1:] or ['geral', '3d']):
        main(q)
