import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
process.env.INLABS_EMAIL = 'a@b.c'; process.env.INLABS_SENHA = 'x'; process.env.SECOES = 'DO1 DO2';
const { processar, lerDia } = await import('../src/ler.mjs');
const { Regras } = await import('../src/regras.mjs');
const { artigoDeXml } = await import('../src/fontes.mjs');

const xml = `<?xml version="1.0"?><article id="1" name="x" artType="Despacho" pubName="DO1" pubDate="23/12/2026" hierarchyStr="Ministério de Minas e Energia/Agência Nacional de Mineração"><body><Identifica><![CDATA[DESPACHO]]></Identifica><Texto><![CDATA[<p>SUPERINTENDÊNCIA DE PRODUÇÃO MINERAL</p><p>Fase de Autorização de Pesquisa</p><p>Concede Alvará de Pesquisa, pelo prazo de 03 anos (123)</p><p>830.100/2026 - ARENITO BONITO MINERACAO LTDA</p><p>Fase de Requerimento de Lavra</p><p>Determina cumprimento de exigência no prazo de 30 dias (51)</p><p>831.201/2022 - MINERAIS DO BRASIL LTDA</p><p>Nega provimento (2826)</p><p>832.000/2020 - SPARK ENERGY MINERAIS DO BRASIL LTDA</p>]]></Texto></body></article>`;
const a = artigoDeXml('t.xml', xml);
const clientes = [
  { id: 'c1', legacy_id: 'L1', nome: 'ARENITO BONITO MINERACAO LTDA', documento: '', processos: [] },
  { id: 'c2', legacy_id: 'L2', nome: 'MINERAIS DO BRASIL LTDA', documento: '', processos: [] },
];
const regras = new Regras({ servicos: [], prazos: [], excluidos: [] });
const r = processar({ artigos: [a], data: '2026-12-23', secao: 'DO1', clientes, publicacoesDoDia: [], regras });
const por = (n) => r.novasPubs.filter((p) => p.cliente_nome.startsWith(n));
assert.equal(por('ARENITO').length, 1, 'alvará do cliente');
assert.equal(por('MINERAIS').length, 1, 'Spark Energy não é o cliente');
assert.equal(por('MINERAIS')[0].processo, '831.201/2022');
const tah = regras.novosServ.filter((s) => /TAH/.test(s.descricao));
assert.equal(tah.length, 3); assert.equal(tah[0].prazo, '2027-01-29');
assert.ok(regras.novosServ.some((s) => /COMUNICAR INÍCIO/.test(s.descricao) && s.prazo === '2027-02-21'));
assert.ok(regras.novosServ.some((s) => /RELATÓRIO FINAL/.test(s.descricao) && s.prazo === '2029-12-23'));
assert.ok(regras.novosServ.some((s) => s.origem === 'DOU / ANM' && s.prazo === '2027-01-22'), 'exigência 30 dias');
assert.equal(r.novosProcessos.length, 2);
// segunda leitura não duplica
const r2 = processar({ artigos: [a], data: '2026-12-23', secao: 'DO1', clientes, publicacoesDoDia: r.novasPubs, regras });
assert.equal(r2.novasPubs.length, 0);
console.log('processar OK:', r.novasPubs.length, 'pubs;', regras.novosServ.length, 'serviços;', regras.novosPrazos.length, 'prazos');

// fluxo completo com banco falso e INLABS simulado
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't-')); fs.writeFileSync(path.join(tmp, 'a.xml'), xml); const zipf = path.join(tmp, 'a.zip');
execFileSync('zip', ['-j', '-q', zipf, path.join(tmp, 'a.xml')]);
const zipBuf = fs.readFileSync(zipf);
const tabelas = { clientes: [{ id: 'c1', legacy_id: 'L1', nome: clientes[0].nome, documento: '', ativo: true }, { id: 'c2', legacy_id: 'L2', nome: clientes[1].nome, documento: '', ativo: true }], processos: [], servicos: [], prazos: [], excluidos: [], publicacoes: [], leituras_dou: [] };
const db = {
  async todos(t, c, f = '') { const m = /&data=eq\.([\d-]+)/.exec(f); return tabelas[t].filter((x) => !m || x.data === m[1]); },
  async inserir(t, rows) { for (const r of rows) { if (t === 'leituras_dou' && tabelas[t].some((x) => x.data_dou === r.data_dou && x.secao === r.secao)) continue; tabelas[t].push({ id: t + tabelas[t].length, ...r }); } },
  async atualizar(t, f, set) { const [k, v] = f.split('&')[0].split('=eq.'); const m2 = /secao=eq\.(\w+)/.exec(f); tabelas[t].filter((x) => String(x[k]) === decodeURIComponent(v) && (!m2 || x.secao === m2[1])).forEach((x) => Object.assign(x, set)); },
  async um(t, f) { const d = /data_dou=eq\.([\d-]+)&secao=eq\.(\w+)/.exec(f); return tabelas[t].find((x) => x.data_dou === d[1] && x.secao === d[2]) || null; },
};
let logins = 0;
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  if (url.includes('logar.php')) { logins++; return new Response('ok', { status: 200, headers: { 'set-cookie': 'inlabs_session_cookie=abc; path=/' } }); }
  if (url.includes('dl=2026-12-23-DO1.zip')) return new Response(zipBuf, { status: 200 });
  if (url.includes('inlabs')) return new Response('<html>Erro. Tente mais tarde. #01</html>', { status: 200 });
  return new Response('<html>bloqueado</html>', { status: 403 });
};
const res = await lerDia(db, '2026-12-23');
console.log(res.join('\n'));
assert.match(res[0], /DO1: lido por INLABS — 2/);
assert.match(res[1], /DO2: NÃO foi possível ler — INLABS: não devolveu ZIP/);
assert.ok(res[1].includes('Pesquisa') && res[1].includes('Base de Dados'));
assert.equal(tabelas.leituras_dou.find((x) => x.secao === 'DO1').situacao, 'lido');
assert.equal(tabelas.leituras_dou.find((x) => x.secao === 'DO2').situacao, 'erro');
assert.equal(tabelas.publicacoes.length, 2); assert.ok(tabelas.servicos.length >= 5);
const res2 = await lerDia(db, '2026-12-23');
assert.match(res2[0], /DO1: já lido por servidor/);
console.log('fluxo completo OK; arquivos temporários restantes:', fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('dou-')).length);

// leitura de PDF (pdf-lib gera um PDF de teste; pdftotext lê)
const { PDFDocument, StandardFonts } = await import('/opt/npm-tools/node_modules/pdf-lib/cjs/index.js');
const { artigoDePdf, lerPdfs } = await import('../src/fontes.mjs');
const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica);
const linhas = ['MINISTERIO DE MINAS E ENERGIA', 'AGENCIA NACIONAL DE MINERACAO', 'Fase de Autorizacao de Pesquisa', 'Concede Alvara de Pesquisa, pelo prazo de 03 anos (123)', '830.100/2026 - ARENITO BONITO MINERACAO LTDA', '830.101/2026 - OUTRA EMPRESA LTDA'];
for (let p = 0; p < 2; p++) { const pg = doc.addPage(); linhas.forEach((l, i) => pg.drawText(l.repeat(p ? 1 : 1) + (p ? ' ' : ''), { x: 40, y: 780 - i * 16, size: 10, font })); for (let k = 0; k < 40; k++) pg.drawText('Texto de enchimento para ter caracteres suficientes na pagina do diario oficial numero ' + k, { x: 40, y: 600 - k * 12, size: 8, font }); }
const pdfp = path.join(tmp, 'x.pdf'); fs.writeFileSync(pdfp, await doc.save());
const arts = await lerPdfs([{ nome: 'DO1.pdf', caminho: pdfp }], '2026-12-23', 'DO1');
const rg = new Regras({ servicos: [], prazos: [], excluidos: [] });
const rp = processar({ artigos: arts, data: '2026-12-23', secao: 'DO1', clientes, publicacoesDoDia: [], regras: rg });
assert.ok(rp.novasPubs.some((p) => p.cliente_nome.startsWith('ARENITO') && p.processo === '830.100/2026'), 'PDF: cliente achado');
console.log('PDF OK:', rp.novasPubs.length, 'pub(s), serviços', rg.novosServ.length);
