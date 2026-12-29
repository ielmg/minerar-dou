// Fontes do DOU em cascata. Tudo em pasta temporária apagada ao final. Nada é guardado em aparelhos do usuário.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { htmlToText, normalize } from './util.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const JORNAIS = {
  1: '1,1000,1010,1020,515,521,522,531,535,536,523,532,540,1040,600,601,602,603,612,613,614,615,616,617,618,619,620,621,622,623,624,625,626,627,628,629,630,631,632,633,701',
  2: '2,2000,529,525,604,605,606,607,634,635,636,637,638,639,640,641,642,643,644,645,646,647,648,649,650,651,652,653,654,655,702',
  3: '3,3000,3020,1040,526,530,608,609,610,611,656,657,658,659,660,661,662,663,664,665,666,667,668,669,670,671,672,673,674,675,676,677',
};
const PQ = 'https://pesquisa.in.gov.br';
const BD_PAGINA = 'https://www.in.gov.br/acesso-a-informacao/dados-abertos/base-de-dados';
const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

const isZip = (b) => b.length > 100 && b[0] === 0x50 && b[1] === 0x4b;
const isPdf = (b) => b.length > 1000 && b.slice(0, 5).toString('latin1') === '%PDF-';
const trecho = (b) => htmlToText(b.slice(0, 600).toString('utf8')).slice(0, 160);

class Cookies {
  constructor() { this.j = new Map(); }
  guardar(r) { for (const c of (r.headers.getSetCookie?.() || [])) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.j.set(kv.slice(0, i).trim(), kv.slice(i + 1)); } }
  header() { return [...this.j].map(([k, v]) => `${k}=${v}`).join('; '); }
}
async function http(url, { cookies, headers = {}, method = 'GET', body, tentativas = 3, timeout = 120000, manual } = {}) {
  let ult;
  for (let k = 1; k <= tentativas; k++) {
    try {
      const h = { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8', ...headers };
      if (cookies?.j.size) h.Cookie = cookies.header();
      let u = url, m = method, bd = body, r;
      for (let salto = 0; salto < 10; salto++) {
        if (cookies?.j.size) h.Cookie = cookies.header();
        r = await fetch(u, { method: m, body: bd, headers: h, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
        cookies?.guardar(r); // guarda os cookies de CADA etapa (o login do INLABS entrega o cookie num redirecionamento)
        const loc = r.headers.get('location');
        if (manual || !loc || ![301, 302, 303, 307, 308].includes(r.status)) break;
        u = new URL(loc, u).href;
        if (r.status !== 307 && r.status !== 308) { m = 'GET'; bd = undefined; delete h['Content-Type']; }
      }
      return r;
    } catch (e) { ult = e; await new Promise((s) => setTimeout(s, 2000 * k)); }
  }
  throw ult;
}

// extrai XML de um ZIP para memória, só os arquivos .xml (usa o utilitário unzip do servidor)
function xmlsDoZip(zipPath, dataIso) {
  const lista = execFileSync('unzip', ['-Z1', zipPath], { maxBuffer: 64 * 1024 * 1024 }).toString().split('\n').filter((n) => /\.xml$/i.test(n));
  return lista.map((n) => ({ nome: path.basename(n), entrada: n }));
}
function lerEntrada(zipPath, entrada) { return execFileSync('unzip', ['-p', zipPath, entrada], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8'); }

// converte XML do DOU em artigo { nome, titulo, orgao, bruto, paras }
export function artigoDeXml(nome, raw) {
  const attr = (a) => { const m = new RegExp('(?:^|[\\s<])' + a + '\\s*=\\s*"([^"]*)"', 'i').exec(raw.slice(0, 3000)); return m ? htmlToText(m[1]) : ''; };
  const id = /<Identifica[^>]*>([\s\S]*?)<\/Identifica>/i.exec(raw);
  const tx = /<Texto[^>]*>([\s\S]*?)<\/Texto>/i.exec(raw);
  let corpo = tx ? tx[1].replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '') : raw;
  // o INLABS às vezes escapa o HTML (&lt;p&gt;)
  if (!/<p[\s>]|<br/i.test(corpo) && /&lt;p/i.test(corpo)) corpo = corpo.replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const titulo = htmlToText(id ? id[1].replace(/<!\[CDATA\[|\]\]>/g, '') : '') || attr('name') || nome;
  const paras = htmlToText(corpo).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const orgao = attr('artCategory') || attr('hierarchyStr') || attr('orgao');
  const cabecalho = htmlToText((/<article\b[^>]*>/i.exec(raw) || [''])[0]); // todos os atributos do artigo (órgão, categoria, etc.)
  const bruto = normalize(orgao + ' ' + cabecalho + ' ' + titulo + ' ' + paras.join(' '));
  return { nome, titulo, orgao, orgaoCabecalho: !!orgao, paras, texto: [titulo, ...paras].join('\n'), bruto };
}

// ---------- 1) INLABS ----------
export async function inlabs(data, secao, cred, tmp) {
  if (!cred?.email || !cred?.senha) throw new Error('INLABS: login/senha não configurados');
  const ck = new Cookies();
  const BASE = 'https://inlabs.in.gov.br/';
  // 1) abre a página inicial (como um navegador) e acha o formulário "Acessar" (o de login, não o de cadastro)
  const home = await http(BASE, { cookies: ck, timeout: 30000 });
  const html = await home.text();
  const campos = (f) => [...f.matchAll(/<input\b[^>]*>/gi)].map((m) => {
    const a = (n) => { const x = new RegExp('\\b' + n + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(m[0]); return x ? (x[1] ?? x[2] ?? '') : ''; };
    return { name: a('name'), type: (a('type') || 'text').toLowerCase(), value: a('value') };
  }).filter((c) => c.name);
  const forms = [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].map((m) => {
    const act = /\baction\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[1]);
    return { action: act ? (act[1] ?? act[2] ?? '') : '', campos: campos(m[2]) };
  });
  // o de login tem exatamente 1 campo de senha; o de cadastro tem 2 ("Repita a senha")
  const fl = forms.find((f) => f.campos.filter((c) => c.type === 'password').length === 1 && !f.campos.some((c) => /nome|fone|cidade|uf|empresa/i.test(c.name)));
  let urlLogin = BASE + 'logar.php';
  const corpo = new URLSearchParams();
  if (fl) {
    urlLogin = new URL(fl.action || 'logar.php', BASE).href;
    for (const c of fl.campos) {
      if (c.type === 'password') corpo.set(c.name, cred.senha);
      else if (c.type === 'hidden') corpo.set(c.name, c.value);
      else if (c.type === 'submit' || c.type === 'button') { if (c.value) corpo.set(c.name, c.value); }
      else corpo.set(c.name, cred.email);
    }
  } else { corpo.set('email', cred.email); corpo.set('password', cred.senha); }
  const r1 = await http(urlLogin, { cookies: ck, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: BASE, Origin: 'https://inlabs.in.gov.br' }, body: corpo.toString(), timeout: 30000 });
  const txt = await r1.text();
  if (!ck.j.has('inlabs_session_cookie')) {
    const info = forms.map((f) => `form ${f.action || '(sem action)'} [${f.campos.map((c) => c.name + ':' + c.type).join(', ')}]`).join(' | ') || 'nenhum formulário encontrado na página inicial';
    throw new Error(`INLABS: login não aceito (HTTP ${r1.status}; enviado para ${urlLogin} com campos ${[...corpo.keys()].join(',')}; cookies recebidos: ${[...ck.j.keys()].join(',') || 'nenhum'}; formulários da página: ${info}; resposta: ${htmlToText(txt).replace(/\s+/g, ' ').slice(0, 300)})`);
  }
  const zip = path.join(tmp, `${data}-${secao}.zip`);
  const r = await http(`https://inlabs.in.gov.br/index.php?p=${data}&dl=${data}-${secao}.zip`, { cookies: ck, headers: { origem: '736372697074' } });
  const buf = Buffer.from(await r.arrayBuffer());
  if (!isZip(buf)) throw new Error(`INLABS: não devolveu ZIP (HTTP ${r.status}) ${trecho(buf)}`);
  fs.writeFileSync(zip, buf);
  try { return xmlsDoZip(zip).map((e) => artigoDeXml(e.nome, lerEntrada(zip, e.entrada))); } finally { fs.rmSync(zip, { force: true }); }
}

// ---------- 2) Pesquisa da Imprensa Nacional (PDF) ----------
const RUIDO = /ISSN\s*1677|Este documento pode ser verificado|^Documento assinado|c[óo]digo de verifica|^\s*\d{1,3}\s*$|^N[ºo°]\s*\d+,\s*(segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo)|^DI[ÁA]RIO OFICIAL DA UNI[ÃA]O\s*$|^Di[áa]rio Oficial da Uni[ãa]o\s*-\s*Se[çc][ãa]o|autenticidade\.html|^,?\s*pelo c[óo]digo|Infraestrutura de Chaves|^N[ºo°]\s*$/i;
const NOVO = /^(\d{3}\.\d{3}\/\d{4}|\d{5}\.\d{6}\/\d{4}|Fase de |FASE DE |DESPACHO|Rela[çc][ãa]o n|\(\d{2,5}\/?\))/;
const ACTS = 'DETERMINA|CONCEDE|NEGA|AUTORIZA|DEFERE|INDEFERE|PRORROGA|APROVA|ARQUIVA|CADUCA|DECLARA|TORNA SEM EFEITO|MULTA|NOTIFICA|INTIMA|APLICA|IMPOE|IMP[ÕO]E|HOMOLOGA|RECONHECE|ACOLHE|REJEITA|ANULA|LIBERA|INTERDITA|COMUNICA|CANCELA|REVOGA|MANT[ÉE]M|ACEITA|RETIFICA|SUSPENDE|REATIVA|DECRETA|OUTORGA|AVERBA';
export function paragrafosDePdf(texto) {
  const out = [];
  for (const pg of texto.split(/<<<PAG \d+>>>/)) {
    const lines = pg.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((t) => t && !RUIDO.test(t));
    if (!lines.length) continue;
    const lens = lines.map((l) => l.length).sort((a, b) => a - b);
    const p90 = lens[Math.min(lens.length - 1, Math.floor(lens.length * 0.9))];
    const lim = Math.max(30, Math.floor(0.82 * p90));
    let buf = '', last = 0;
    for (const t of lines) {
      if (!buf) { buf = t; last = t.length; continue; }
      if (last >= lim && !/[\.;:!\?]$/.test(buf) && !NOVO.test(t)) buf += ' ' + t; else { out.push(buf); buf = t; }
      last = t.length;
    }
    if (buf) out.push(buf);
  }
  const res = [];
  for (const b of out) {
    let s = b.replace(/\s+(?=\d{3}\.\d{3}\/\d{4}-\s?[A-Za-zÀ-ÿ])/g, '\n').replace(/\s+(?=FASE DE [A-ZÀ-Ú])/g, '\n').replace(new RegExp('\\s+(?=(?:' + ACTS + ')\\b[^()]{0,170}\\(\\d{2,5}/?\\))', 'gi'), '\n').replace(/\s+(?=RELA[ÇC][ÃA]O N[ºo°] \d)/gi, '\n');
    for (const q of s.split('\n')) if (q.trim()) res.push(q.trim());
  }
  return res;
}
function pdfParaTexto(pdfPath) {
  const n = +(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [pdfPath]).toString())?.[1] || 0);
  let all = '';
  const txt = execFileSync('pdftotext', ['-enc', 'UTF-8', pdfPath, '-'], { maxBuffer: 512 * 1024 * 1024 }).toString('utf8');
  txt.split('\f').forEach((p, i) => { if (p.trim()) all += `<<<PAG ${i + 1}>>>\n${p}\n`; });
  return { texto: all, paginas: n, caracteres: txt.length };
}
export function artigoDePdf(nome, texto, data, secao) {
  const paras = paragrafosDePdf(texto).map((p) => p.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFD\uFFFE\uFFFF]/g, '')).filter((p) => p.trim());
  const titulo = `Pesquisa DOU (PDF) ${secao} ${nome}`;
  return { nome: `PQ-${secao}-${nome}.xml`, titulo, orgao: 'Diário Oficial da União', paras, texto: paras.join('\n'), bruto: normalize(paras.join(' ')) };
}
export async function lerPdfs(pdfs, data, secao) {
  return pdfs.map(({ nome, caminho }) => {
    const { texto, paginas, caracteres } = pdfParaTexto(caminho);
    if (paginas < 1 || caracteres < 150 * paginas) throw new Error(`o texto do PDF ficou ilegível (${nome}): páginas=${paginas} caracteres=${caracteres}`);
    return artigoDePdf(nome, texto, data, secao);
  });
}
export async function pesquisa(data, secao, tmp) {
  const n = +secao[2];
  const [y, m, d] = data.split('-');
  const ck = new Cookies();
  await http(PQ + '/imprensa/core/start.action', { cookies: ck, timeout: 60000 });
  const body = new URLSearchParams({ 'edicao.jornal_hidden': '', 'edicao.jornal': JORNAIS[n], 'edicao.dtInicio': `${d}/${m}`, 'edicao.dtFim': `${d}/${m}`, 'edicao.ano': y }).toString();
  const r = await http(PQ + '/imprensa/core/jornalList.action', { cookies: ck, method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: PQ + '/imprensa/core/start.action' }, timeout: 90000 });
  const html = await r.text();
  const lista = [...html.matchAll(/redirecionaSelect\('(https:\/\/download\.in\.gov\.br[^']+)'\)/g)].map((x) => x[1].replace(/&amp;/g, '&'));
  if (!lista.length) {
    if (/Nenhum item encontrado/.test(html)) return { vazio: true, artigos: [] };
    throw new Error(`Pesquisa: a página não listou nenhum PDF (HTTP ${r.status}) ${htmlToText(html).slice(0, 120)}`);
  }
  const pdfs = [];
  try {
    for (const [i, u] of lista.entries()) {
      const nome = path.basename(u.split('?')[0]);
      const dest = path.join(tmp, `PQ-${data}-${secao}-${i}.pdf`);
      let erro = '';
      for (let t = 1; t <= 3 && !fs.existsSync(dest); t++) {
        const rr = await http(u, { cookies: ck, headers: { Referer: PQ + '/imprensa/core/jornalList.action' }, timeout: 600000, tentativas: 1 }).catch((e) => ({ erro: e }));
        if (rr.erro) { erro = rr.erro.message; } else {
          const b = Buffer.from(await rr.arrayBuffer());
          if (isPdf(b)) fs.writeFileSync(dest, b); else erro = `HTTP ${rr.status}, não é PDF: ${trecho(b)}`;
        }
        if (!fs.existsSync(dest) && t < 3) await new Promise((s) => setTimeout(s, 20000));
      }
      if (!fs.existsSync(dest)) throw new Error(`Pesquisa: download do PDF falhou (${nome}): ${erro}`);
      pdfs.push({ nome, caminho: dest });
    }
    return { artigos: await lerPdfs(pdfs, data, secao) };
  } finally { for (const p of pdfs) fs.rmSync(p.caminho, { force: true }); }
}

// ---------- 3) Base de Dados de Publicações (pacote mensal) ----------
export async function baseDados(data, secao, tmp) {
  if (!/^DO[123]$/.test(secao)) throw new Error('Base de Dados: edição extra já vem dentro do pacote mensal');
  const n = +secao[2];
  const [y, m] = data.split('-');
  const mes = MESES[+m - 1];
  const urls = [`?ano=${y}&mes=${encodeURIComponent(mes)}`, `?ano=${y}&mes=${mes.replace('ç', 'c')}`, `?ano=${y}&mes=${+m}`, ''].map((q) => BD_PAGINA + q);
  const tag = new RegExp(`S0${n}${m}${y}(?:_Atualizado\\w*)?\\.zip`, 'i');
  const links = [];
  for (const u of urls) {
    try {
      const html = (await (await http(u, { timeout: 60000 })).text()).replace(/\\\//g, '/').replace(/&amp;/g, '&');
      for (const mm of html.matchAll(/(?:https?:)?\/[^\s"'<>\\]*?S0[123]\d{6}(?:_Atualizado\w*)?\.zip[^\s"'<>\\]*/gi)) if (tag.test(mm[0])) links.push(new URL(mm[0], u).href);
    } catch { /* tenta a próxima */ }
    if (links.length) break;
  }
  if (!links.length) throw new Error(`Base de Dados: link do pacote S0${n}${m}${y} não encontrado na página (site mudou, fora do ar, bloqueado ou mês ainda não publicado)`);
  const ord = [...new Set(links)].sort((a, b) => (+(/[?&]t=(\d+)/.exec(b)?.[1] || 0)) - (+(/[?&]t=(\d+)/.exec(a)?.[1] || 0)));
  const zip = path.join(tmp, `BD-S0${n}${m}${y}.zip`);
  let erro = '';
  for (const u of ord) {
    try {
      const r = await http(u, { headers: { Referer: BD_PAGINA }, timeout: 900000, tentativas: 2 });
      const b = Buffer.from(await r.arrayBuffer());
      if (isZip(b)) { fs.writeFileSync(zip, b); break; }
      erro = `HTTP ${r.status}, não é ZIP: ${trecho(b)}`;
    } catch (e) { erro = e.message; }
  }
  if (!fs.existsSync(zip)) throw new Error('Base de Dados: download falhou: ' + erro);
  try {
    const arts = []; let total = 0, max = '';
    for (const e of xmlsDoZip(zip)) {
      const raw = lerEntrada(zip, e.entrada);
      const pm = /pubDate\s*=\s*"([^"]+)"/.exec(raw.slice(0, 4096));
      if (!pm) continue;
      const iso = /^(\d{2})\/(\d{2})\/(\d{4})/.test(pm[1]) ? pm[1].replace(/^(\d{2})\/(\d{2})\/(\d{4}).*/, '$3-$2-$1') : pm[1].slice(0, 10);
      total++; if (iso > max) max = iso;
      if (iso === data) arts.push(artigoDeXml(e.nome, raw));
    }
    if (!arts.length && max < data) throw new Error(`Base de Dados: o pacote (${total} matérias, mais recente ${max || 'nenhuma'}) ainda não contém o dia ${data}`);
    return arts;
  } finally { fs.rmSync(zip, { force: true }); }
}
