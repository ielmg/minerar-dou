// Casamento de clientes e leitura de atos (porte fiel das regras do programa PowerShell)
import { normalize, digits, foldKeepCase, esc } from './util.mjs';

const LEAD = new Set(['INTERESSADO','INTERESSADA','TITULAR','REQUERENTE','EMPRESA','CLIENTE','NOME','SOCIAL','RAZAO','CONTRATANTE','CESSIONARIO','CESSIONARIA','CEDENTE','FAVOR','PARA','POR','PELA','PELO','DA','DE','DO','DAS','DOS','EM','NA','NO','COM','SR','SRA','PROCESSO','CNPJ','CPF','SOCIEDADE','PESSOA','JURIDICA','NUMERO','ALVARA','REQUERIMENTO','RELATORIO','A','O','E']);
const OK_AFTER = new Set(['LTDA','LIMITADA','EIRELI','ME','EPP','SA','CPF','CNPJ','PROCESSO','CESSIONARIO','CEDENTE','TITULAR','REQUERENTE','ALVARA','SEI','NEGA','CONCEDE','AUTORIZA','DETERMINA','DEFERE','INDEFERE','PRORROGA','APROVA','ARQUIVA','CADUCA','DECLARA','TORNA','RETIFICA','OUTORGA','ANULA','FASE','DESPACHO','RELACAO','O','A','E','DE','DA','DO','NO','NA','EM','PARA','POR','COM']);
const STOP = new Set(['LTDA','LIMITADA','EIRELI','ME','EPP','SA','S','A','S A','EMPRESA','COMERCIO','INDUSTRIA','SERVICOS','SERVICO','MINERACAO','EXTRACAO','DE','DA','DO','DAS','DOS','E']);
const SKIP = ['LTDA','LIMITADA','EIRELI','ME','EPP','SA','EMPRESA','COMERCIO','INDUSTRIA','SERVICOS','SERVICO','MINERACAO','EXTRACAO','DE','DA','DO','DAS','DOS','E'];
const COMMON = new Set(['SANTA','SANTO','SERRA','NOVA','NOVO','BRASIL','BRASILEIRA','MINAS','GERAIS','GRUPO','CENTRAL','NACIONAL','INTERNACIONAL','PEDRA','PEDRAS','AREIA','AREIAS','BRITA','BRITAS','CONSTRUTORA','CONSTRUCOES','TRANSPORTES','TRANSPORTE','EMPREENDIMENTOS','PARTICIPACOES','AGREGADOS','MATERIAIS','CALCARIO','GRANITO','MARMORE','MINERADORA','MINERAIS','MINERIO','MINERIOS','FERRO','OURO','BAHIA','GOIAS','PARANA','CARVAO','AGROPECUARIA','AGRICOLA','GERAL','UNIAO','SUL','NORTE','LESTE','OESTE']);

export function clientNameKeys(name) {
  const n = normalize(name).replace(/[^A-Z0-9]+/g, ' ').trim();
  return n.split(' ').filter((t) => t.length >= 3 && !STOP.has(t));
}

function startBoundary(fold, index, skip) {
  let pre = fold.slice(0, index);
  for (;;) {
    const t = pre.replace(/\s+$/, '');
    if (t.length === 0) return true;
    if (!/\p{L}/u.test(t[t.length - 1])) return true;
    const m = /([A-Za-z]+)$/.exec(t);
    if (!m) return true;
    const w = m[1], wu = w.toUpperCase();
    if (skip.includes(wu)) { pre = t.slice(0, t.length - w.length); continue; }
    if (w === w.toLowerCase()) return true;
    if (LEAD.has(wu)) return true;
    return false;
  }
}
function endBoundary(fold, endIndex, name) {
  if (/(^| )(LTDA|LIMITADA|EIRELI|ME|EPP|SA)$/.test(name)) return true;
  const m = /^(\s+)([A-Za-z]+)/.exec(fold.slice(endIndex));
  if (!m) return true;
  const w = m[2];
  if (w === w.toLowerCase()) return true;
  return OK_AFTER.has(w.toUpperCase());
}
function tokenStartOk(fold, token) {
  let found = false;
  const rx = new RegExp('(?<![A-Za-z0-9])' + esc(token) + '(?![A-Za-z0-9])', 'gi');
  for (const m of fold.matchAll(rx)) { found = true; if (startBoundary(fold, m.index, SKIP)) return true; }
  return !found;
}

// Prepara o texto (um dia inteiro do DOU) uma vez só
export function prepararTexto(text) {
  return { text, norm: normalize(text).replace(/[^A-Z0-9]+/g, ' '), fold: foldKeepCase(text), dig: digits(text) };
}

export function nomeNoTexto(P, clientName) {
  const { norm, fold } = P;
  const name = normalize(clientName).replace(/[^A-Z0-9]+/g, ' ').trim();
  if (name.length >= 6) {
    const nameRx = name.split(' ').filter(Boolean).map(esc).join('[^A-Za-z0-9]+');
    const rx = new RegExp('(?<![A-Za-z0-9])' + nameRx + '(?![A-Za-z0-9])', 'gi');
    for (const m of fold.matchAll(rx)) {
      if (startBoundary(fold, m.index, []) && endBoundary(fold, m.index + m[0].length, name)) return 'NOME';
    }
  }
  const unique = [...new Set(clientNameKeys(clientName))];
  if (unique.length >= 2 && tokenStartOk(fold, unique[0])) {
    let matched = 0;
    for (const t of unique) if (new RegExp('(?<![A-Z0-9])' + esc(t) + '(?![A-Z0-9])').test(norm)) matched++;
    if (matched >= 2 && (matched === unique.length || (unique.length >= 4 && matched >= unique.length - 1))) return 'NOME PARCIAL - CONFERIR';
  }
  if (unique.length >= 1) {
    const first = unique[0];
    if (first.length >= 5 && !COMMON.has(first) && tokenStartOk(fold, first)) {
      const terminators = ['LTDA','LIMITADA','EIRELI','ME','EPP','SA','S','A'];
      const tolerated = ['DE','DA','DO','DAS','DOS','E','MINERACAO','EXTRACAO','COMERCIO','INDUSTRIA','SERVICOS','SERVICO','EMPRESA'];
      const rx = new RegExp('(?<![A-Z0-9])' + esc(first) + '(?![A-Z0-9])', 'g');
      for (const m of norm.matchAll(rx)) {
        const after = norm.slice(m.index + m[0].length).trim();
        const words = after.split(' ').filter((w) => w !== '').slice(0, 4);
        let extra = false;
        for (const w of words) {
          if (terminators.includes(w)) break;
          if (/\d/.test(w) || w.length < 2) break;
          if (unique.includes(w) || tolerated.includes(w)) continue;
          extra = true; break;
        }
        if (!extra) return 'NOME PARCIAL - CONFERIR';
      }
    }
  }
  return '';
}

// cliente: {nome, documento, processos:[...]}
export function casarCliente(P, cliente) {
  const hits = [];
  const nh = nomeNoTexto(P, cliente.nome);
  if (nh) hits.push(nh);
  const doc = digits(cliente.documento);
  if ((doc.length === 11 || doc.length === 14) && P.dig.includes(doc)) hits.push('DOCUMENTO');
  for (const p of cliente.processos || []) {
    const pd = digits(p);
    if (pd.length >= 10 && P.dig.includes(pd)) hits.push('PROC:' + p);
  }
  return hits;
}

export function anmDeSei(v) {
  const m = /(?<![0-9.])\d{5}\.(\d{6})\/(\d{4})-\d{2}(?!\d)/.exec(String(v));
  if (!m) return '';
  return m[1].slice(0, 3) + '.' + m[1].slice(3, 6) + '/' + m[2];
}

const GLUE = /(?<=[A-Z\)\.])(?=[A-Z][a-zà-ú]+(?: [A-Za-zà-ú\.,]+){0,12} \(\d{2,5}\/?\)\s*\d{3}\.\d{3}\/\d{4})/g;
const GLUE2 = /(?<=[0-9A-Za-zà-ú\)\.])(?=(?:Determina|Concede|Nega|Autoriza|Defere|Indefere|Prorroga|Aprova|Arquiva|Caduca|Declara|Torna sem efeito|Multa|Interdita|Libera|Anula|Homologa|Reconhece|Acolhe|Rejeita|Notifica|Intima|Comunica|Aplica|Impõe|Lavra|Emite|Cobra|Convoca|Adverte|Suspende|Retifica|Outorga|Aceita|Extingue|Revoga|Decreta|Admite|Averba)[^\n]{0,250}?\(\d{2,5}\/?\)\s*$)/g;
const KNOWN_ACT = /^(DETERMINA|CONCEDE|NEGA|AUTORIZA|DEFERE|INDEFERE|PRORROGA|APROVA|ARQUIVA|CADUCA|DECLARA|TORNA SEM EFEITO|MULTA|INTERDITA|LIBERA|ANULA|HOMOLOGA|RECONHECE|ACOLHE|REJEITA|NOTIFICA|INTIMA|COMUNICA|APLICA|IMPOE|LAVRA|EMITE|COBRA|CONVOCA|ADVERTE|SUSPENDE)/;

// parágrafos de um artigo -> blocos (um por processo ANM) que pertencem ao cliente
export function blocosDoCliente(paras, cliente) {
  let parts = paras.flatMap((p) => String(p).replace(GLUE, '\n').split('\n')).filter((x) => x.trim());
  parts = parts.flatMap((p) => p.replace(GLUE2, '\n').split('\n')).filter((x) => x.trim());
  const records = [];
  let fase = '', ato = '', atoCodigo = '', current = null;
  for (const raw of parts) {
    const line = String(raw).trim();
    if (!line) continue;
    const norm = normalize(line);
    if (/^FASE DE /.test(norm)) { if (current) { records.push(current); current = null; } fase = line; continue; }
    const isProcessLine = /(?<![0-9.])\d{3}\.\d{3}\/\d{4}(?:-\d{2})?(?![0-9])/.test(line);
    const isKnownAct = KNOWN_ACT.test(norm);
    const hasDeadline = /\bPRAZO\b|\bPRAZOS\b|\b\d{1,4}\s+DIAS?\b/.test(norm);
    const hasObrig = /EXIGENCIA|PAGAMENTO|RECOLHIMENTO|DEFESA|RECURSO|MANIFESTACAO|AUTO DE INFRACAO|AUTUACAO|MULTA|GRU|DEBITO|APRESENTACAO DE DOCUMENT/.test(norm);
    const hasCode = /\(\d{2,5}\)\s*$/.test(line);
    if (!isProcessLine && (isKnownAct || hasDeadline || hasObrig || hasCode)) {
      if (current) { records.push(current); current = null; }
      ato = line; atoCodigo = '';
      const m = /\((\d+)\)\s*$/.exec(line); if (m) atoCodigo = m[1];
      continue;
    }
    const anm = /(?<![0-9.])\d{3}\.\d{3}\/\d{4}(?:-\d{2})?(?![0-9])/.exec(line);
    if (anm) { if (current) records.push(current); current = { processo: anm[0], texto: line, fase, ato, atoCodigo }; continue; }
    if (/(?<![0-9.])\d{5}\.\d{6}\/\d{4}-\d{2}\s*[-–—]\s*(?=\p{L})/u.test(line)) {
      if (current) records.push(current);
      current = { processo: anmDeSei(line), texto: line, fase, ato, atoCodigo }; continue;
    }
    if (current) current.texto = (current.texto + ' ' + line).trim();
  }
  if (current) records.push(current);

  const registered = (cliente.processos || []).filter((p) => String(p || '').trim());
  const out = [];
  for (const r of records) {
    const rd = digits(r.processo);
    const crit = [];
    let procMatched = false;
    for (const rp of registered) {
      const rpd = digits(rp);
      if (rpd.length >= 10 && rd === rpd) { crit.push('PROC:' + rp); procMatched = true; break; }
    }
    if (!procMatched) {
      const hits = casarCliente(prepararTexto(r.texto), { ...cliente, processos: [] });
      for (const h of hits) crit.push(h);
    }
    if (!crit.length) continue;
    const full = [];
    if (r.fase) full.push(r.fase);
    if (r.ato) full.push(r.ato);
    full.push(r.texto);
    out.push({ texto: full.join('\r\n'), processo: String(r.processo || ''), criterios: crit.join(', '), fase: r.fase, ato: r.ato, atoCodigo: r.atoCodigo });
  }
  return out;
}

export function detectarTipo(txt) {
  const n = normalize(txt);
  const tipos = [['EXIGENCIA','Exigência'],['ALVARA DE PESQUISA','Alvará de Pesquisa'],['REQUERIMENTO DE LAVRA','Requerimento de Lavra'],['CONCESSAO DE LAVRA','Concessão de Lavra'],['GUIA DE UTILIZACAO','Guia de Utilização'],['LICENCIAMENTO','Licenciamento'],['CESSAO','Cessão'],['PRORROGACAO','Prorrogação'],['DISPONIBILIDADE','Disponibilidade'],['CADUCIDADE','Caducidade'],['ARQUIVAMENTO','Arquivamento']];
  for (const [k, v] of tipos) if (n.includes(k)) return v;
  return 'Publicação ANM';
}
