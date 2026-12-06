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

## Pedidos anteriores e preços pagos

O botão **Pedidos anteriores** lê os PDFs de pedido que o vendedor manda (o espelho do pedido da Masterprint) e guarda: número, data, itens, quantidade, valor unitário, valor com IPI, frete e total. Com isso:

- cada produto mostra o **último preço pago** (com IPI) e a quantidade;
- **Repetir último pedido** (ou qualquer pedido do histórico) coloca os mesmos itens no pedido atual;
- tocando na foto, aparece o histórico de preços daquele produto;
- aba **Itens comprados**: tudo que já foi comprado, com nº de compras, quantidade total, último preço, menor/maior, variação e gráfico da evolução do preço;
- aba **Gasto por mês**: total gasto por mês (com IPI e frete);
- itens que ficaram mais caros que na compra anterior ganham uma seta ▲ vermelha, e a sincronização avisa quais subiram.

**De onde vêm os PDFs:** o vendedor manda pelo WhatsApp. Salve o PDF na pasta **Pedidos Masterprint** do seu Google Drive:

- **iPhone:** na conversa, abra o PDF → botão Compartilhar → **Drive** (precisa do app Google Drive instalado) → escolha a pasta **Pedidos Masterprint** → Enviar.
- **PC:** no WhatsApp Desktop/Web, baixe o PDF e arraste para a pasta no drive.google.com (ou salve direto na pasta, se usa o Google Drive para computador).

Depois, no site: **Pedidos anteriores → Sincronizar com Google Drive**. PDFs que já foram lidos não são lidos de novo; se o vendedor mandar uma versão nova do mesmo pedido (ex.: já fechado), ela substitui a anterior.

**Onde ficam os valores:** num arquivo oculto do próprio app no *seu* Google Drive (não no GitHub). O site é público, mas os preços só aparecem para quem entra com a sua conta. Também dá para **Importar PDF de pedido** manualmente; sem login, fica salvo só no navegador daquele aparelho.

O ID do cliente do Google fica em [`site/config.js`](site/config.js).
