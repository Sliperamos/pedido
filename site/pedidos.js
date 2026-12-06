/* Histórico de pedidos Masterprint: lê o PDF do pedido (espelho enviado pelo vendedor),
   guarda no Google Drive do usuário (pasta oculta do app) e mostra preços no site. */
(function () {
  const CFG = Object.assign({googleClientId: '', pasta: 'Pedidos Masterprint'}, window.MP_CONFIG || {});
  const SCOPES = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.appdata';
  const HFILE = 'historico-pedidos.json';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const num = s => parseFloat(String(s).replace(/\./g, '').replace(',', '.'));
  const isNum = s => /^-?[\d.]+,\d+$/.test(String(s).trim());
  const brl = v => (v == null || isNaN(v)) ? '—' : v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
  const dbr = iso => iso ? iso.split('-').reverse().join('/') : '';
  const store = {get(k, d) {try {const v = localStorage.getItem(k); return v ? JSON.parse(v) : d} catch (e) {return d}}, set(k, v) {try {localStorage.setItem(k, JSON.stringify(v))} catch (e) {}}};

  let H = store.get('mp-hist', {v: 1, pedidos: {}, arquivos: {}});
  let token = null, tokenExp = 0, tokenClient = null, histFileId = null;

  // ---------------- leitor do PDF ----------------
  async function pdfLines(buf) {
    if (!window.pdfjsLib) await loadScript('lib/pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
    const doc = await pdfjsLib.getDocument({data: buf}).promise;
    const out = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      const it = tc.items.filter(i => i.str.trim()).map(i => ({s: i.str.trim(), x: i.transform[4], y: i.transform[5]}))
        .sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const i of it) {let L = lines.find(l => Math.abs(l.y - i.y) < 2.5); if (!L) {L = {y: i.y, it: [], p}; lines.push(L)} L.it.push(i)}
      lines.forEach(L => {L.it.sort((a, b) => a.x - b.x); L.text = L.it.map(i => i.s).join(' ')});
      out.push(...lines);
    }
    return out;
  }
  function after(lines, re) { // valor numérico à direita de um rótulo, na mesma linha
    for (const L of lines) {
      const i = L.it.findIndex((t, k) => re.test(t.s) || (k > 0 && re.test(L.it[k - 1].s + ' ' + t.s)));
      if (i < 0) continue;
      const v = L.it.slice(i + 1).find(t => isNum(t.s));
      if (v) return num(v.s);
    }
    return null;
  }
  async function parsePedido(buf) {
    const lines = await pdfLines(buf);
    const all = lines.map(l => l.text).join('\n');
    if (!/PEDIDO:/i.test(all)) throw new Error('não parece um pedido da Masterprint');
    const numero = (all.match(/PEDIDO:\s*([\d.]+)/) || [])[1] || '';
    const sit = (all.match(/Situação Pedido:\s*([^\n]*?)\s+Grupo:/) || [])[1] || '';
    const datas = (all.match(/\b\d{2}\/\d{2}\/\d{4}\b/g) || []).filter(d => d !== '00/00/0000');
    const d0 = datas[0] || '';
    const data = d0 ? d0.split('/').reverse().join('-') : '';
    const vend = (all.match(/Vendedor:\s*([A-Za-zÀ-ú]+)/) || [])[1] || '';
    const pgto = (all.match(/Forma Pgto:\s*\d*\s*([^\n]+)/) || [])[1] || '';
    const prazo = (all.match(/Desc\.Pgto\.:\s*[\d\s-]*?([\d/ ]*DIAS[^\n]*)/i) || [])[1] || '';
    const itens = [];
    for (let k = 0; k < lines.length; k++) {
      const L = lines[k], f = L.it[0];
      if (!f || !/^\d{9}$/.test(f.s) || f.x > 60) continue;
      const desc = L.it.filter(t => t.x > 65 && t.x < 248).map(t => t.s);
      const ns = L.it.filter(t => t.x >= 280 && isNum(t.s)).map(t => num(t.s));
      for (let j = k + 1; j < lines.length; j++) { // continuação da descrição
        const M = lines[j];
        if (M.it[0] && /^\d{9}$/.test(M.it[0].s)) break;
        if (M.it.length && M.it[0].x > 65 && M.it[0].x < 120 && !M.it.some(t => isNum(t.s) && t.x > 270)) desc.push(M.text); else break;
      }
      if (ns.length < 5) continue;
      const [q, vu, sub, icm, ipi] = ns;
      const vf = ns.length > 8 ? ns[8] : Math.round(vu * (1 + ipi / 100) * 100) / 100; // 'Total Final' unitário do PDF
      itens.push({c: f.s, desc: desc.join(' ').replace(/^MP-/, '').replace(/\s+/g, ' ').trim(), q, vu, sub, icm, ipi, vf});
    }
    if (!itens.length) throw new Error('não encontrei itens no PDF');
    const produtos = after(lines, /Valor Produtos/) ?? itens.reduce((a, i) => a + i.sub, 0);
    const vipi = after(lines, /IPI\.{3,}/) ?? itens.reduce((a, i) => a + i.sub * i.ipi / 100, 0);
    const frete = after(lines, /Valor do Frete/) ?? 0;
    const total = after(lines, /Valor do Pedido/);
    const soma = Math.round((produtos + vipi + frete) * 100) / 100;
    return {numero, data, situacao: sit.replace(/^\d+\s*-\s*/, '').trim(), vendedor: vend, pagamento: [pgto.trim(), prazo.trim()].filter(Boolean).join(' · '),
      itens, produtos, ipi: vipi, frete, total: total ?? soma, confere: total == null || Math.abs(total - soma) < 0.05};
  }

  // ---------------- histórico ----------------
  function merge(p, arquivo) {
    const old = H.pedidos[p.numero];
    if (old && old.arquivo && arquivo && old.arquivo.mod > arquivo.mod) return false; // já tem versão mais nova
    H.pedidos[p.numero] = {...p, arquivo, importado: new Date().toISOString()};
    return true;
  }
  const lista = () => Object.values(H.pedidos).sort((a, b) => (b.data || '').localeCompare(a.data || '') || b.numero.localeCompare(a.numero));
  let lastIdx = null;
  function index() {
    lastIdx = new Map();
    for (const p of lista().slice().reverse()) for (const i of p.itens) {
      const h = lastIdx.get(i.c) || []; h.push({data: p.data, numero: p.numero, q: i.q, vu: i.vu, vf: i.vf, ipi: i.ipi}); lastIdx.set(i.c, h);
    }
  }
  function altas(numeros) { // itens dos pedidos novos que ficaram mais caros que na compra anterior
    lastIdx = null; const out = [];
    for (const n of numeros) {
      const p = H.pedidos[n]; if (!p) continue;
      for (const i of p.itens) {
        const h = API.hist(i.c), k = h.findIndex(x => x.numero === n);
        if (k > 0 && i.vf > h[k - 1].vf * 1.005) out.push(`${i.c} ${(window.MPApp && MPApp.nameOf(i.c)) || i.desc}: ${brl(h[k - 1].vf)} → ${brl(i.vf)} (+${((i.vf / h[k - 1].vf - 1) * 100).toFixed(1).replace('.', ',')}%)`);
      }
    }
    return out.length ? '\n\n▲ Ficaram mais caros que na compra anterior:\n' + out.join('\n') : '';
  }
  function saveLocal() {store.set('mp-hist', H); lastIdx = null; window.MPApp && MPApp.render(); renderHist(); renderItens(); renderMes()}
  const API = {
    last(code) {if (!lastIdx) index(); const h = lastIdx.get(code); return h ? h[h.length - 1] : null},
    hist(code) {if (!lastIdx) index(); return lastIdx.get(code) || []},
    brl, dbr,
    trend(code) { // compara a última compra com a anterior
      const h = API.hist(code); if (h.length < 2) return null;
      const a = h[h.length - 2].vf, b = h[h.length - 1].vf;
      return {prev: a, last: b, pct: a ? (b - a) / a * 100 : 0};
    },
    trendTag(code) {
      const t = API.trend(code); if (!t || Math.abs(t.pct) < 0.5) return '';
      return `<span class="trend ${t.pct > 0 ? 'tup' : 'tdown'}" title="em relação à compra anterior (${brl(t.prev)})">${t.pct > 0 ? '▲' : '▼'} ${Math.abs(t.pct).toFixed(1).replace('.', ',')}%</span>`;
    },
  };
  window.MPHist = API;

  // ---------------- Google Drive ----------------
  function loadScript(src) {return new Promise((res, rej) => {const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('não carregou ' + src)); document.head.appendChild(s)})}
  async function getToken(interactive) {
    if (token && Date.now() < tokenExp - 60000) return token;
    if (!CFG.googleClientId) throw new Error('login do Google ainda não configurado');
    if (!window.google || !google.accounts) await loadScript('https://accounts.google.com/gsi/client');
    return new Promise((res, rej) => {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CFG.googleClientId, scope: SCOPES,
        callback: r => {if (r.error) return rej(new Error(r.error)); token = r.access_token; tokenExp = Date.now() + r.expires_in * 1000; store.set('mp-google', true); res(token)},
        error_callback: e => rej(new Error(e.type === 'popup_closed' ? 'login cancelado' : (e.message || e.type))),
      });
      tokenClient.requestAccessToken({prompt: interactive ? '' : 'none'});
    });
  }
  async function g(path, opt = {}) {
    const r = await fetch((path.startsWith('http') ? '' : 'https://www.googleapis.com/drive/v3/') + path, {...opt, headers: {Authorization: 'Bearer ' + token, ...(opt.headers || {})}});
    if (r.status === 401) {token = null; throw new Error('o login expirou, toque em Sincronizar de novo')}
    if (!r.ok) throw new Error('Google Drive respondeu ' + r.status + ': ' + (await r.text()).slice(0, 160));
    return r;
  }
  const q = s => encodeURIComponent(s);
  async function loadRemote() {
    const r = await (await g(`files?spaces=appDataFolder&q=${q(`name='${HFILE}'`)}&fields=files(id,modifiedTime)`)).json();
    if (!r.files.length) return null;
    histFileId = r.files[0].id;
    return (await g(`files/${histFileId}?alt=media`)).json();
  }
  async function saveRemote() {
    const body = JSON.stringify(H);
    if (histFileId) return g(`https://www.googleapis.com/upload/drive/v3/files/${histFileId}?uploadType=media`, {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body});
    const meta = {name: HFILE, parents: ['appDataFolder']};
    const fd = new FormData();
    fd.append('metadata', new Blob([JSON.stringify(meta)], {type: 'application/json'}));
    fd.append('file', new Blob([body], {type: 'application/json'}));
    const r = await (await g('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {method: 'POST', body: fd})).json();
    histFileId = r.id;
  }
  async function sync() {
    setStatus('Entrando no Google…');
    await getToken(true);
    setStatus('Lendo histórico salvo…');
    const remote = await loadRemote();
    if (remote && remote.pedidos) { // junta: vale a versão de arquivo mais nova de cada pedido
      for (const p of Object.values(remote.pedidos)) {const o = H.pedidos[p.numero]; if (!o || (p.arquivo?.mod || '') >= (o.arquivo?.mod || '')) H.pedidos[p.numero] = p}
      H.arquivos = {...remote.arquivos, ...H.arquivos};
    }
    setStatus(`Procurando a pasta “${CFG.pasta}”…`);
    const fr = await (await g(`files?q=${q(`name='${CFG.pasta.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`)}&fields=files(id)`)).json();
    let novos = 0, erros = []; const mudou = [];
    if (!fr.files.length) erros.push(`Não achei a pasta “${CFG.pasta}” no seu Drive. Crie uma pasta com esse nome exato e coloque os PDFs nela.`);
    else {
      const ids = fr.files.map(f => `'${f.id}' in parents`).join(' or ');
      const ls = await (await g(`files?q=${q(`(${ids}) and trashed=false and (mimeType='application/pdf' or name contains '.pdf' or name contains '.PDF')`)}&fields=files(id,name,modifiedTime)&pageSize=500&orderBy=modifiedTime`)).json();
      const pend = ls.files.filter(f => H.arquivos[f.id] !== f.modifiedTime);
      let k = 0;
      for (const f of pend) {
        setStatus(`Lendo ${++k}/${pend.length}: ${f.name}`);
        try {
          const buf = await (await g(`files/${f.id}?alt=media`)).arrayBuffer();
          const p = await parsePedido(buf);
          if (merge(p, {id: f.id, name: f.name, mod: f.modifiedTime})) {novos++; mudou.push(p.numero)}
        } catch (e) {erros.push(`${f.name}: ${e.message}`)}
        H.arquivos[f.id] = f.modifiedTime;
      }
    }
    H.sincronizado = new Date().toISOString();
    saveLocal();
    await saveRemote();
    setStatus(`Sincronizado ✓ ${novos ? novos + ' pedido(s) novo(s) ou atualizado(s).' : 'Nada novo.'}${erros.length ? '\n' + erros.join('\n') : ''}${altas(mudou)}`);
  }

  // ---------------- tela ----------------
  function setStatus(t) {const el = $('#hstatus'); if (el) el.textContent = t}
  function renderHist() {
    const box = $('#hlist'); if (!box) return;
    const ps = lista();
    $('#hcount').textContent = ps.length ? `${ps.length} pedido${ps.length > 1 ? 's' : ''}` : '';
    const btn = $('#repeatLast'); if (btn) btn.hidden = !ps.length;
    if (!ps.length) {box.innerHTML = '<p class="hempty">Nenhum pedido ainda. Sincronize com o Google Drive ou importe um PDF de pedido.</p>'; return}
    box.innerHTML = ps.map(p => {
      const nm = c => (window.MPApp && MPApp.nameOf(c));
      return `<details class="hp" data-n="${esc(p.numero)}"><summary>
        <span class="hd">${esc(dbr(p.data))}</span><span class="hn">Pedido ${esc(p.numero)}</span>
        <span class="hs ${/fechado/i.test(p.situacao) && !/não/i.test(p.situacao) ? 'ok' : ''}">${esc(p.situacao || '')}</span>
        <span class="ht">${esc(brl(p.total))}</span></summary>
        <div class="scroll"><table class="htab stack"><thead><tr><th>Código</th><th>Produto</th><th>Qtd</th><th>Unit.</th><th>c/ IPI</th><th>Subtotal</th></tr></thead><tbody>
        ${p.itens.map(i => `<tr><td class="code">${esc(i.c)}</td><td>${esc(nm(i.c) || i.desc)}</td><td class="r">${esc(i.q.toLocaleString('pt-BR'))}</td><td class="r">${esc(brl(i.vu))}</td><td class="r">${esc(brl(i.vf))}</td><td class="r">${esc(brl(i.sub))}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="hsum">Produtos ${esc(brl(p.produtos))} · IPI ${esc(brl(p.ipi))} · Frete ${esc(brl(p.frete))} · <b>Total ${esc(brl(p.total))}</b>${p.confere ? '' : ' <span class="hwarn">(a soma não bateu com o total do PDF — confira)</span>'}</div>
        <div class="hmeta">${esc([p.vendedor && 'Vendedor ' + p.vendedor, p.pagamento, p.arquivo && p.arquivo.name].filter(Boolean).join(' · '))}</div>
        <div class="row"><button class="ubtn" type="button" data-rep="${esc(p.numero)}">Repetir este pedido</button><button class="ubtn alt" type="button" data-del="${esc(p.numero)}">Remover do histórico</button></div>
      </details>`;
    }).join('');
    const s = H.sincronizado ? 'Última sincronização: ' + new Date(H.sincronizado).toLocaleString('pt-BR') : '';
    if (!$('#hstatus').textContent) setStatus(s);
  }
  // ----- itens comprados -----
  const pct = (a, b) => a ? (b - a) / a * 100 : 0;
  const fpct = v => (v > 0 ? '+' : '') + v.toFixed(1).replace('.', ',') + '%';
  function itens() {
    if (!lastIdx) index();
    const out = [];
    for (const [c, h] of lastIdx) {
      const first = h[0], last = h[h.length - 1], vfs = h.map(x => x.vf);
      const p = lista().find(p => p.itens.some(i => i.c === c)), it = p && p.itens.find(i => i.c === c);
      out.push({c, nome: (window.MPApp && MPApp.nameOf(c)) || (it && it.desc) || c, h, vezes: h.length, qtd: h.reduce((a, x) => a + x.q, 0),
        gasto: h.reduce((a, x) => a + x.q * x.vf, 0), last, first, min: Math.min(...vfs), max: Math.max(...vfs), var: pct(first.vf, last.vf)});
    }
    return out;
  }
  let openItem = null;
  function renderItens() {
    const box = $('#hitens'); if (!box) return;
    const f = ($('#iq').value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    let xs = itens().filter(x => !f || (x.c + ' ' + x.nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(f));
    const sort = $('#isort').value;
    const by = {rec: (a, b) => (b.last.data || '').localeCompare(a.last.data || ''), qtd: (a, b) => b.qtd - a.qtd, gasto: (a, b) => b.gasto - a.gasto,
      sub: (a, b) => b.var - a.var, nome: (a, b) => a.nome.localeCompare(b.nome, 'pt')}[sort];
    xs.sort(by);
    if (!xs.length) {box.innerHTML = `<p class="hempty">${Object.keys(H.pedidos).length ? 'Nenhum item com esse filtro.' : 'Nenhum pedido ainda.'}</p>`; return}
    box.innerHTML = `<table class="itab"><thead><tr><th>Produto</th><th>Compras</th><th>Total</th><th>Último preço</th><th>Menor / maior</th><th>Variação</th></tr></thead><tbody>${xs.map(x => {
      const cls = x.var > 0.5 ? 'tup' : x.var < -0.5 ? 'tdown' : 'teq';
      const row = `<tr class="irow" data-ic="${esc(x.c)}"><td><div class="in">${esc(x.nome)}</div><div class="ic code">${esc(x.c)}</div></td>
        <td data-l="Compras">${x.vezes}×</td><td data-l="Total">${esc(x.qtd.toLocaleString('pt-BR'))} un</td>
        <td data-l="Último">${esc(brl(x.last.vf))} <span class="ic">${esc(dbr(x.last.data))}</span></td>
        <td data-l="Menor / maior">${x.vezes > 1 ? esc(brl(x.min)) + ' / ' + esc(brl(x.max)) : '—'}</td>
        <td data-l="Variação" class="${cls}">${x.vezes > 1 ? (cls === 'teq' ? 'igual' : (x.var > 0 ? '▲ ' : '▼ ') + fpct(x.var)) : '1ª compra'}</td></tr>`;
      return row + (openItem === x.c ? `<tr class="idet"><td colspan="6"><div class="fig" data-chart="${esc(x.c)}"><svg></svg></div>
        <div class="ilist">${x.h.slice().reverse().map(h => `<span>${esc(dbr(h.data))} · pedido ${esc(h.numero)} · ${esc(h.q.toLocaleString('pt-BR'))} un · <b>${esc(brl(h.vf))}</b>/un c/ IPI (${esc(brl(h.vu))} + ${esc(String(h.ipi).replace('.', ','))}% IPI)</span>`).join('')}
        <span>Gasto total com este item: <b>${esc(brl(x.gasto))}</b></span></div></td></tr>` : '');
    }).join('')}</tbody></table>`;
    const fig = box.querySelector('[data-chart]'); if (fig) drawChart(fig, itens().find(x => x.c === openItem).h);
  }
  function drawChart(fig, h) {
    const svg = fig.querySelector('svg');
    const draw = () => {
      const W = fig.clientWidth, Hh = fig.clientHeight; if (!W) return;
      const pad = {l: 64, r: 16, t: 16, b: 30};
      const t = h.map(x => new Date(x.data + 'T12:00').getTime()), v = h.map(x => x.vf);
      let lo = Math.min(...v), hi = Math.max(...v); if (hi - lo < 0.01) {lo *= 0.9; hi *= 1.1} const sp = hi - lo; lo -= sp * 0.15; hi += sp * 0.15;
      const t0 = Math.min(...t), t1 = Math.max(...t);
      const X = x => t1 === t0 ? (pad.l + (W - pad.l - pad.r) / 2) : pad.l + (x - t0) / (t1 - t0) * (W - pad.l - pad.r);
      const Y = y => pad.t + (1 - (y - lo) / (hi - lo)) * (Hh - pad.t - pad.b);
      const ticks = [lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1];
      const pts = h.map((x, i) => [X(t[i]), Y(v[i])]);
      const narrow = W < 520;
      svg.innerHTML = ticks.map(y => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(y)}" y2="${Y(y)}" stroke="currentColor" stroke-opacity=".12"/><text x="${pad.l - 8}" y="${Y(y) + 4}" text-anchor="end" font-size="12" fill="currentColor" fill-opacity=".6">${esc(brl(y))}</text>`).join('')
        + `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--blue2)" stroke-width="2.5" stroke-linejoin="round"/>`
        + pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4.5" fill="var(--card)" stroke="var(--blue2)" stroke-width="2.5"><title>${esc(dbr(h[i].data))}: ${esc(brl(v[i]))}</title></circle>`).join('')
        + h.map((x, i) => (!narrow || i === 0 || i === h.length - 1) ? `<text x="${pts[i][0]}" y="${Hh - 8}" text-anchor="${i === 0 && h.length > 1 ? 'start' : i === h.length - 1 && h.length > 1 ? 'end' : 'middle'}" font-size="12" fill="currentColor" fill-opacity=".6">${esc(dbr(x.data).slice(0, 5) + '/' + x.data.slice(2, 4))}</text>` : '').join('');
    };
    draw();
    if (drawChart.ro) drawChart.ro.disconnect();
    drawChart.ro = new ResizeObserver(draw); drawChart.ro.observe(fig);
  }
  // ----- gasto por mês -----
  function renderMes() {
    const box = $('#hmes'); if (!box) return;
    const ps = lista(); if (!ps.length) {box.innerHTML = '<p class="hempty">Nenhum pedido ainda.</p>'; return}
    const m = new Map();
    for (const p of ps) {const k = (p.data || '').slice(0, 7); const o = m.get(k) || {total: 0, n: 0, frete: 0, ipi: 0}; o.total += p.total || 0; o.frete += p.frete || 0; o.ipi += p.ipi || 0; o.n++; m.set(k, o)}
    const ks = [...m.keys()].sort().reverse(), max = Math.max(...[...m.values()].map(o => o.total));
    const tot = ps.reduce((a, p) => a + (p.total || 0), 0);
    const ano = new Date().getFullYear() + '', totAno = ps.filter(p => (p.data || '').startsWith(ano)).reduce((a, p) => a + (p.total || 0), 0);
    const mes = n => {const [y, mm] = n.split('-'); return ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+mm - 1] + '/' + y.slice(2)};
    box.innerHTML = `<div class="msum"><div><b>${esc(brl(tot))}</b><span>total em ${ps.length} pedido${ps.length > 1 ? 's' : ''}</span></div><div><b>${esc(brl(totAno))}</b><span>em ${ano}</span></div><div><b>${esc(brl(tot / Math.max(1, m.size)))}</b><span>média por mês com compra</span></div></div>`
      + ks.map(k => {const o = m.get(k); return `<div class="mrow"><span>${esc(mes(k))}</span><div class="mbar"><i style="width:${(o.total / max * 100).toFixed(1)}%"></i></div><span class="mv">${esc(brl(o.total))}</span><span class="mc">${o.n} pedido${o.n > 1 ? 's' : ''} · IPI ${esc(brl(o.ipi))} · frete ${esc(brl(o.frete))}</span></div>`}).join('');
  }
  function showTab(t) {
    document.querySelectorAll('#histdlg .tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
    document.querySelectorAll('#histdlg [data-pane]').forEach(p => p.hidden = p.dataset.pane !== t);
    if (t === 'itens') renderItens(); if (t === 'mes') renderMes();
  }
  function repeat(numero) {
    const p = H.pedidos[numero]; if (!p || !window.MPApp) return;
    MPApp.loadOrder(p.itens.map(i => ({c: i.c, q: i.q, n: i.desc})));
    $('#histdlg').close();
  }

  document.addEventListener('DOMContentLoaded', init);
  if (document.readyState !== 'loading') init();
  function init() {
    if (init.done) return; init.done = true;
    $('#btnHist').addEventListener('click', () => {renderHist(); $('#histdlg').showModal()});
    $('#hsync').hidden = !CFG.googleClientId;
    // carrega o login do Google antes do toque: no iPhone a janela de login só abre se for chamada direto do toque
    if (CFG.googleClientId) loadScript('https://accounts.google.com/gsi/client').catch(() => {});
    $('#hnocfg').hidden = !!CFG.googleClientId;
    $('#hsync').addEventListener('click', async () => {
      const b = $('#hsync'); b.disabled = true;
      try {await sync()} catch (e) {setStatus('Erro: ' + e.message)}
      b.disabled = false;
    });
    $('#hfile').addEventListener('change', async e => {
      const fs = [...e.target.files]; let ok = 0, err = []; const mudou = [];
      for (const f of fs) {
        try {const p = await parsePedido(await f.arrayBuffer()); if (merge(p, {name: f.name, mod: new Date(f.lastModified).toISOString()})) {ok++; mudou.push(p.numero)}} catch (x) {err.push(f.name + ': ' + x.message)}
      }
      saveLocal(); e.target.value = '';
      if (token) try {await saveRemote()} catch (x) {}
      setStatus(`${ok} pedido(s) importado(s).${err.length ? '\n' + err.join('\n') : ''}${token ? '' : '\nFicou salvo neste aparelho; sincronize com o Google para levar aos outros.'}${altas(mudou)}`);
    });
    $('#hlist').addEventListener('click', e => {
      const r = e.target.closest('[data-rep]'); if (r) return repeat(r.dataset.rep);
      const d = e.target.closest('[data-del]');
      if (d) {
        if (d.dataset.arm !== '1') {d.dataset.arm = '1'; d.textContent = 'Toque de novo para remover'; return}
        delete H.pedidos[d.dataset.del]; saveLocal(); if (token) saveRemote().catch(() => {});
      }
    });
    document.querySelector('#histdlg .tabs').addEventListener('click', e => {const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab)});
    $('#iq').addEventListener('input', renderItens);
    $('#isort').addEventListener('change', renderItens);
    $('#hitens').addEventListener('click', e => {const r = e.target.closest('[data-ic]'); if (!r) return; openItem = openItem === r.dataset.ic ? null : r.dataset.ic; renderItens()});
    $('#repeatLast').addEventListener('click', () => {const p = lista()[0]; if (p) repeat(p.numero)});
    renderHist();
  }
  API.parsePedido = parsePedido;
})();
