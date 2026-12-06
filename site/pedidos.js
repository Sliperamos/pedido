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
  function saveLocal() {store.set('mp-hist', H); lastIdx = null; window.MPApp && MPApp.render(); renderHist()}
  const API = {
    last(code) {if (!lastIdx) index(); const h = lastIdx.get(code); return h ? h[h.length - 1] : null},
    hist(code) {if (!lastIdx) index(); return lastIdx.get(code) || []},
    brl, dbr,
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
    let novos = 0, erros = [];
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
          if (merge(p, {id: f.id, name: f.name, mod: f.modifiedTime})) novos++;
        } catch (e) {erros.push(`${f.name}: ${e.message}`)}
        H.arquivos[f.id] = f.modifiedTime;
      }
    }
    H.sincronizado = new Date().toISOString();
    saveLocal();
    await saveRemote();
    setStatus(`Sincronizado ✓ ${novos ? novos + ' pedido(s) novo(s) ou atualizado(s).' : 'Nada novo.'}${erros.length ? '\n' + erros.join('\n') : ''}`);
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
      const fs = [...e.target.files]; let ok = 0, err = [];
      for (const f of fs) {
        try {const p = await parsePedido(await f.arrayBuffer()); if (merge(p, {name: f.name, mod: new Date(f.lastModified).toISOString()})) ok++} catch (x) {err.push(f.name + ': ' + x.message)}
      }
      saveLocal(); e.target.value = '';
      if (token) try {await saveRemote()} catch (x) {}
      setStatus(`${ok} pedido(s) importado(s).${err.length ? '\n' + err.join('\n') : ''}${token ? '' : '\nFicou salvo neste aparelho; sincronize com o Google para levar aos outros.'}`);
    });
    $('#hlist').addEventListener('click', e => {
      const r = e.target.closest('[data-rep]'); if (r) return repeat(r.dataset.rep);
      const d = e.target.closest('[data-del]');
      if (d) {
        if (d.dataset.arm !== '1') {d.dataset.arm = '1'; d.textContent = 'Toque de novo para remover'; return}
        delete H.pedidos[d.dataset.del]; saveLocal(); if (token) saveRemote().catch(() => {});
      }
    });
    $('#repeatLast').addEventListener('click', () => {const p = lista()[0]; if (p) repeat(p.numero)});
    renderHist();
  }
  API.parsePedido = parsePedido;
})();
