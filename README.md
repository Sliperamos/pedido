# Pedido Masterprint

Página para pesquisar produtos nos catálogos da Masterprint (foto, código, código de barras) e montar o texto do pedido.

**Abrir:** https://sliperamos.github.io/pedido/

## Como usar

1. Pesquise como lembrar do produto: `glossy 180`, `vinil holográfico`, `pla preto fosco`, ou parte do código (`302010`).
2. Toque na foto para ver a página do catálogo com o produto marcado.
3. Ajuste a quantidade e toque em **Adicionar**.
4. No pedido, toque em **Copiar texto** e cole onde for mandar (WhatsApp, e-mail…):

```
302010003 - PAPEL FOTO GLOSSY 180g/m² - 3 un
231010026 - Filamento PLA Básico Preto - 1 un
```

O pedido fica guardado no navegador do aparelho (não vai para o GitHub).

## Atualizar quando sair catálogo novo

1. Entre na pasta [`catalogo-geral`](catalogo-geral) ou [`catalogo-3d`](catalogo-3d).
2. **Add file → Upload files**, arraste o PDF novo, **Commit changes**. Pode apagar o antigo — se ficar mais de um, vale o enviado por último.
3. Em uns 15 minutos o site está atualizado. Acompanhe em **Actions**; no resumo da execução aparecem os códigos que entraram e saíram.

Os nomes já revisados continuam valendo para os códigos que não mudaram. Produtos novos ganham o nome lido automaticamente da página.

Para reprocessar sem trocar o PDF: **Actions → Atualizar catálogo e publicar → Run workflow** e escolha o catálogo.

## Como funciona

| Pasta | O que tem |
|---|---|
| `site/` | A página publicada: `index.html`, `catalogo.json` (os produtos) e `pages/` (as páginas do catálogo em JPG) |
| `catalogo-geral/`, `catalogo-3d/` | Os PDFs da Masterprint |
| `extrator/` | O programa em Python que lê o PDF: OCR com Tesseract, acha os códigos de 9 dígitos, recorta cada produto e monta o `catalogo.json` |
| `extrator/ovgeral.py`, `extrator/ov3d.py` | Correções manuais de nomes, cores e recortes |
| `.github/workflows/publicar.yml` | O robô: quando um PDF muda, roda o extrator, salva o resultado e publica o site |

Para corrigir um nome errado: edite `site/catalogo.json` (procure o código) ou acrescente uma linha em `extrator/ovgeral.py`.
