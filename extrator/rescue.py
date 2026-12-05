"""Segunda passada: procura códigos perto de rótulos 'Produto' com OCR só de dígitos em recorte ampliado."""
import sys, os, re, json, subprocess, tempfile, glob
from extract import load_words, find_codes, CODE_RE, fixdigits
from PIL import Image, ImageOps

def ocr_digits(img):
    with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as f:
        img.save(f.name)
        r = subprocess.run(['tesseract', f.name, '-', '-l', 'eng', '--psm', '6', '-c', 'tessedit_char_whitelist=0123456789 '],
                           capture_output=True, text=True, env={**os.environ, 'OMP_THREAD_LIMIT': '1'})
        os.unlink(f.name)
    return r.stdout

def rescue(png, tsvs):
    im = Image.open(png).convert('L')
    W, H = im.size
    words = []
    for t, s in tsvs:
        words += load_words(t, s)
    have = find_codes(words)
    labels = [w for w in words if re.search(r'pro[dđ]u[tl]o', w['t'], re.I)]
    found = []
    for w in labels:
        x0 = max(0, int(w['x'] - 60)); y0 = max(0, int(w['y'] - 8))
        x1 = min(W, int(w['x'] + 330)); y1 = min(H, int(w['y'] + w['h'] * 3.2))
        crop = im.crop((x0, y0, x1, y1))
        crop = crop.resize((crop.width * 4, crop.height * 4), Image.BICUBIC)
        crop = ImageOps.autocontrast(crop)
        txt = ocr_digits(crop) + ' ' + ocr_digits(crop.point(lambda v: 255 if v > 150 else 0))
        for m in CODE_RE.finditer(txt.replace(' ', ' ')):
            found.append(dict(code=m.group(1), x=w['x'], y=w['y'] + w['h'], w=120, h=w['h'], src='rescue'))
    return have, found

