// Leitor do DOU — roda no servidor (GitHub Actions). Só lê; nada é salvo em celular/iPad/PC do usuário.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Db } from './db.mjs';
import { normalize, digits, hojeBrasilia, addDays } from './util.mjs';
import { prepararTexto, casarCliente, blocosDoCliente, detectarTipo } from './casar.mjs';
import { Regras } from './regras.mjs';
import * as F from './fontes.mjs';

const ORGAOS = (process.env.FILTRO_ORGAO || 'MINISTERIO DE MINAS E ENERGIA|AGENCIA NACIONAL DE MINERACAO').split('|').map(normalize);
const SOMENTE_ANM = process.env.SOMENTE_ANM !== '0';
const SECOES = (process.env.SECOES || 'DO1 DO2 DO3 DO1E DO2E DO3E').split(/\s+/).filter(Boolean);
const POR = process.env.EXECUTADO_POR || 'servidor';
const curto = (s) => String(s).replace(/\s+/g, ' ').slice(0, 400);

// processa os artigos de uma seção; devolve contadores
export function processar({ artigos, data, secao, clientes, publicacoesDoDia, regras }) {
  const ids = new Set(publicacoesDoDia.map((p) => p.legacy_id));
  const tuplas = new Set(publicacoesDoDia.map((p) => `${p.cliente_nome}|${p.processo}|${p.texto}`));
  const novasPubs = []; const novosProcessos = [];
  let lidos = 0, anm = 0, hitsCli = 0, servicos = 0, jaExistiam = 0;
  for (const a of artigos) {
    lidos++;
    // com o órgão do cabeçalho (INLABS/Base de Dados), vale só ele; sem cabeçalho (PDF), vale o texto
    // sem órgão no cabeçalho a matéria é DESCARTADA (nunca se olha o texto: prefeitura que cita a ANM passaria)
    if (SOMENTE_ANM) {
      if (!a.orgaoCabecalho && process.env.PERMITIR_PDF !== '1') continue;
      const alvoOrgao = a.orgaoCabecalho ? normalize(a.orgao) : a.bruto;
      if (!ORGAOS.some((o) => alvoOrgao.includes(o))) continue;
    }
    anm++;
    const P = prepararTexto(a.texto);
    for (const c of clientes) {
      const hits = casarCliente(P, c);
      if (!hits.length) continue;
      hitsCli++;
      const blocos = blocosDoCliente(a.paras, c);
      let n = 0;
      for (const b of blocos) {
        n++;
        const proc = b.processo;
        if (proc && /(^|, )PROC:|DOCUMENTO|(^|, )NOME(,|$)|TERMO:/.test(b.criterios) && !/NOME PARCIAL/.test(b.criterios)) {
          const m = /\d{3}\.\d{3}\/\d{4}(?:-\d{2})?/.exec(proc);
          if (m && !c.processos.some((x) => digits(x) === digits(m[0]))) { c.processos.push(m[0]); novosProcessos.push({ cliente_id: c.id, numero: m[0], automatico: true }); }
        }
        const tipo = b.ato ? String(b.ato).replace(/\(\d+\)\s*$/, '').trim() : detectarTipo(a.titulo + '\r\n' + b.texto);
        let finger = normalize(`${proc}|${tipo}|${b.texto}`); if (finger.length > 180) finger = finger.slice(0, 180);
        const legacy = `${data}|${secao}|${a.nome}|${c.legacy_id || c.id}|${n}|${finger}`;
        if (ids.has(legacy) || tuplas.has(`${c.nome}|${proc}|${b.texto}`)) { jaExistiam++; continue; }
        const pub = { legacy_id: legacy, data, cliente_nome: c.nome, cliente_id: c.id, processo: proc, secao, tipo: tipo || 'Publicação ANM', titulo: a.titulo, orgao: a.orgao, status: 'NOVO', fase: b.fase || '', codigo_ato: b.atoCodigo || '', texto: b.texto, criterios: b.criterios, extra: { ato: n, arquivo: a.nome } };
        ids.add(legacy); tuplas.add(`${c.nome}|${proc}|${b.texto}`);
        novasPubs.push(pub);
        regras.exigencia(pub);
        if (proc) servicos += regras.alvara(pub);
      }
    }
  }
  return { novasPubs, novosProcessos, lidos, anm, hitsCli, servicos, jaExistiam };
}

async function obterSecao(data, secao, tmp, cred, manual) {
  const erros = []; const extra = /^DO[123]E$/.test(secao);
  const tentativas = [];
  if (cred.email && cred.senha) tentativas.push(['INLABS', () => F.inlabs(data, secao, cred, tmp)]);
  else erros.push('INLABS: sem login/senha configurados');
  // O PDF do caderno vem como um bloco só, sem o órgão de cada matéria: ele mistura ANM com prefeituras e outros
  // órgãos e liga cliente à publicação errada. Por isso fica DESLIGADO (só liga com PERMITIR_PDF=1 no workflow).
  const pdfLigado = process.env.PERMITIR_PDF === '1';
  if (!extra) {
    if (pdfLigado) tentativas.push(['Pesquisa da Imprensa Nacional (PDF)', async () => { const r = await F.pesquisa(data, secao, tmp); return r; }]);
    else erros.push('PDF da Imprensa Nacional: desligado (mistura órgãos e liga cliente errado)');
    tentativas.push(['Base de Dados de Publicações', () => F.baseDados(data, secao, tmp)]);
    if (manual && pdfLigado) tentativas.push(['PDF enviado manualmente', async () => ({ artigos: await F.lerPdfs([manual], data, secao) })]);
  }
  for (const [nome, fn] of tentativas) {
    try {
      const r = await fn();
      const artigos = Array.isArray(r) ? r : r.artigos;
      return { fonte: nome, artigos, vazio: !!r.vazio, erros };
    } catch (e) { erros.push(`${nome}: ${curto(e.message.replace(/^(INLABS|Pesquisa|Base de Dados): /, ''))}`); }
  }
  return { falhou: true, erros };
}

async function reservar(db, data, secao, forcar) {
  const ex = await db.um('leituras_dou', `data_dou=eq.${data}&secao=eq.${secao}`);
  const agora = Date.now();
  if (ex && !forcar) {
    const idade = (agora - new Date(ex.concluido_em || ex.iniciado_em)) / 3600000;
    if (ex.situacao === 'lendo' && idade < 0.5) return { pular: `já está sendo lido por ${ex.por || 'outro'}` };
    if (ex.situacao === 'lido' && !(data === hojeBrasilia() && idade > 2)) return { pular: `já lido por ${ex.por || 'outro'} (${ex.fonte || ''})` };
  }
  const row = { data_dou: data, secao, situacao: 'lendo', por: POR, iniciado_em: new Date().toISOString(), concluido_em: null, detalhe: '' };
  if (ex) await db.atualizar('leituras_dou', `id=eq.${ex.id}`, row); else await db.inserir('leituras_dou', [row], 'data_dou,secao');
  return {};
}

export async function lerDia(db, data, { forcar = false, manuais = {} } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dou-'));
  const resumo = [];
  try {
    const cred = { email: (process.env.INLABS_EMAIL || '').trim(), senha: (process.env.INLABS_SENHA || '').replace(/[\r\n]+$/g, '') };
    const [cli, proc, serv, praz, exc, pubs] = await Promise.all([
      db.todos('clientes', 'id,legacy_id,nome,documento,ativo'), db.todos('processos', 'cliente_id,numero'),
      db.todos('servicos', 'id,legacy_id,cliente_id,cliente_nome,processo,descricao,origem,prazo,prazo_anm_legacy_id,concluido'),
      db.todos('prazos', 'legacy_id,processo,tipo'), db.todos('excluidos', 'colecao,dados,legacy_id'),
      db.todos('publicacoes', 'legacy_id,cliente_nome,processo,texto', `&data=eq.${data}`),
    ]);
    const clientes = cli.filter((c) => c.ativo !== false).map((c) => ({ ...c, processos: proc.filter((p) => p.cliente_id === c.id).map((p) => p.numero) }));
    if (!clientes.length) throw new Error('nenhum cliente cadastrado');
    const regras = new Regras({ servicos: serv, prazos: praz, excluidos: exc });
    for (const secao of SECOES) {
      const r = await reservar(db, data, secao, forcar);
      if (r.pular) { resumo.push(`${secao}: ${r.pular}`); continue; }
      const o = await obterSecao(data, secao, tmp, cred, manuais[secao]);
      if (o.falhou) {
        if (/^DO[123]E$/.test(secao)) { await db.atualizar('leituras_dou', `data_dou=eq.${data}&secao=eq.${secao}`, { situacao: 'lido', fonte: 'sem edição extra', concluido_em: new Date().toISOString(), detalhe: curto(o.erros.join(' | ')) }); continue; }
        const motivo = o.erros.join(' | ');
        await db.atualizar('leituras_dou', `data_dou=eq.${data}&secao=eq.${secao}`, { situacao: 'erro', concluido_em: new Date().toISOString(), detalhe: motivo.slice(0, 1800) });
        resumo.push(`${secao}: NÃO foi possível ler — ${motivo}`);
        continue;
      }
      const res = processar({ artigos: o.artigos, data, secao, clientes, publicacoesDoDia: [...pubs, ...exc.filter((e) => e.colecao === 'publicacoes' && e.dados && e.dados.data === data).map((e) => ({ legacy_id: e.dados.legacy_id, cliente_nome: e.dados.cliente_nome, processo: e.dados.processo, texto: e.dados.texto }))], regras });
      pubs.push(...res.novasPubs);
      const ps = res.novasPubs.map(({ cliente_id, ...p }) => p);
      if (ps.length) await db.inserir('publicacoes', ps, 'legacy_id');
      if (res.novosProcessos.length) await db.inserir('processos', res.novosProcessos, 'cliente_id,numero');
      await db.atualizar('leituras_dou', `data_dou=eq.${data}&secao=eq.${secao}`, { situacao: 'lido', fonte: o.fonte, concluido_em: new Date().toISOString(), encontradas: ps.length, detalhe: `${o.erros.length ? 'Fontes que falharam antes: ' + curto(o.erros.join(' | ')) + '. ' : ''}${res.lidos} matérias lidas (${res.anm} no filtro MME/ANM).${o.vazio ? ' Sem edição nesta data.' : ''}` });
      resumo.push(`${secao}: lido por ${o.fonte} — ${ps.length} publicação(ões) nova(s) [${res.lidos} matérias lidas, ${res.anm} da ANM/MME, ${res.hitsCli} casaram com clientes, ${res.jaExistiam} já existiam ou estavam na Lixeira]${o.erros.length ? ' | fontes que falharam antes: ' + curto(o.erros.join(' | ')) : ''}`);
    }
    // grava serviços, prazos e ajustes de uma vez
    if (regras.novosServ.length) await db.inserir('servicos', regras.novosServ, 'legacy_id');
    if (regras.novosPrazos.length) await db.inserir('prazos', regras.novosPrazos, 'legacy_id');
    for (const p of regras.patches) await db.atualizar(p.tabela, `legacy_id=eq.${encodeURIComponent(p.legacy_id)}`, p.set);
    resumo.push(`serviços criados: ${regras.novosServ.length}; prazos criados: ${regras.novosPrazos.length}`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return resumo;
}

// PDFs enviados manualmente: bucket "dou-manual" no Supabase Storage, nome AAAA-MM-DD-DO1.pdf (apagados após a leitura)
async function manuaisDoStorage(url, key, data, tmp) {
  const out = {};
  try {
    const h = { apikey: key, Authorization: 'Bearer ' + key };
    const l = await fetch(`${url}/storage/v1/object/list/dou-manual`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: '', limit: 100 }) });
    if (!l.ok) return out;
    for (const f of await l.json()) {
      const m = /^(\d{4}-\d{2}-\d{2})-(DO[123])\.pdf$/i.exec(f.name || '');
      if (!m || m[1] !== data) continue;
      const r = await fetch(`${url}/storage/v1/object/dou-manual/${f.name}`, { headers: h });
      if (!r.ok) continue;
      const caminho = path.join(tmp, f.name); fs.writeFileSync(caminho, Buffer.from(await r.arrayBuffer()));
      out[m[2].toUpperCase()] = { nome: f.name, caminho, storage: f.name };
    }
  } catch { /* sem bucket: ignora */ }
  return out;
}

async function principal() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_KEY não configurados nos segredos');
  const db = new Db(url, key);
  const args = process.argv.slice(2);
  const forcar = args.includes('--forcar');
  let datas = [];
  const di = args.indexOf('--data'); if (di >= 0) datas = [args[di + 1]];
  const modo = process.env.MODO || 'diario';
  const pedidos = modo === 'pedidos' || args.includes('--pedidos') ? await db._f('/pedidos_leitura?atendido_em=is.null&order=criado_em').catch(() => []) : [];
  for (const p of pedidos) datas.push(p.data_dou);
  if (!datas.length && modo !== 'pedidos') { const h = hojeBrasilia(); datas = [addDays(h, -1), h]; }
  datas = [...new Set(datas)];
  if (!datas.length) { console.log('Nada a ler.'); return; }
  let falhas = 0;
  for (const d of datas) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'man-'));
    try {
      const man = await manuaisDoStorage(url, key, d, tmp);
      const resumo = await lerDia(db, d, { forcar: forcar || pedidos.some((p) => p.data_dou === d), manuais: man });
      console.log(`== ${d}\n` + resumo.join('\n'));
      if (resumo.some((x) => /NÃO foi possível/.test(x))) falhas++;
      for (const m of Object.values(man)) await fetch(`${url}/storage/v1/object/dou-manual/${m.storage}`, { method: 'DELETE', headers: { apikey: key, Authorization: 'Bearer ' + key } }).catch(() => {});
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  for (const p of pedidos) await db.atualizar('pedidos_leitura', `id=eq.${p.id}`, { atendido_em: new Date().toISOString() });
  if (falhas) { console.log(`Terminou com ${falhas} dia(s) com falha — o motivo está no registro de leituras do app.`); process.exitCode = 0; }
}
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) principal().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
