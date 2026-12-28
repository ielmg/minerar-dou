// Regras automáticas: alvará de pesquisa (início, RFP, TAH), RFP aprovado -> lavra, prazos de exigência.
import { normalize, digits, addDays, addYears, diffDays, parseIso, iso } from './util.mjs';

export function anosAlvara(texto) {
  const n = normalize(texto);
  for (const p of [/\bPRAZO\s*(?:DE|:|=|-)?\s*(\d{1,2})\s*ANO(?:\(S\)|S)?\b/, /\bVALIDADE\s*(?:DE|:|=|-)?\s*(\d{1,2})\s*ANOS?\b/, /\bVIGENCIA\s*(?:DE|:|=|-)?\s*(\d{1,2})\s*ANOS?\b/, /\bPOR\s+(\d{1,2})\s*ANOS?\b/]) {
    const m = p.exec(n);
    if (m) { const y = +m[1]; if (y >= 1 && y <= 10) return y; }
  }
  return 0;
}
export function novoAlvaraPesquisa(pub) {
  const header = normalize(`${pub.fase} ${pub.tipo} ${pub.texto}`);
  if (/PRORROG|RETIFIC|TORNA SEM EFEITO|ANULA|INDEFERE|NEGA|CADUC|DISPONIBILIDADE/.test(header)) return false;
  if (/CESSAO|ANUENCIA|AVERBA|TRANSFERENCIA/.test(normalize(`${pub.fase} ${pub.tipo}`))) return false;
  const phase = normalize(pub.fase), act = normalize(pub.tipo);
  if (!/PESQUISA/.test(header)) return false;
  if (/FASE DE AUTORIZACAO DE PESQUISA/.test(phase) && /CONCEDE|ALVARA/.test(act)) return true;
  if (/CONCEDE\s+ALVARA\s+DE\s+PESQUISA|OUTORGA\s+ALVARA\s+DE\s+PESQUISA/.test(header)) return true;
  if (/(OUTORGA|CONCEDE)\b[^.;]{0,80}?ALVARA\(?S?\)?\s+DE\s+PESQUISA/.test(header)) return true;
  return false;
}
export function rfpAprovado(pub) {
  const full = normalize(`${pub.fase} ${pub.tipo} ${pub.texto}`);
  if (!/RELATORIO\s+(?:FINAL\s+)?DE\s+PESQUISA|RELATORIO\s+FINAL/.test(full)) return false;
  if (!/\bAPROVA(?:DO|CAO)?\b/.test(full)) return false;
  const head = normalize(`${pub.fase} ${pub.tipo}`);
  if (/CESSAO|ANUENCIA|AVERBA|TRANSFERENCIA/.test(head)) return false;
  const t = String(pub.texto).slice(0, 600);
  if (/NAO APROVA|REPROVA|NEGATIVO|INSUFICIENTE|NAO ACEITA|INDEFERE|NEGA APROVACAO|RELATORIO\s+PARCIAL/.test(normalize(`${head} ${t}`))) return false;
  return true;
}
export function infoPrazo(texto, tipo) {
  const all = `${tipo}\r\n${texto}`;
  const norm = normalize(all);
  let days = 0;
  for (const p of [/\bprazo\s*(?:de|para|:|-)?\s*(\d{1,4})\s*dias?\b/i, /\bno\s+prazo\s+de\s+(\d{1,4})\s*dias?\b/i, /\bem\s+(\d{1,4})\s*dias?\b/i, /\bdentro\s+de\s+(\d{1,4})\s*dias?\b/i, /\bat[eé]\s+(\d{1,4})\s*dias?\b/i]) {
    const m = p.exec(all); if (m) { days = +m[1]; break; }
  }
  if (days <= 0 && /(EXIGENCIA|PAGAMENTO|PAGAR|RECOLHIMENTO|RECOLHER|DEFESA|RECURSO|MANIFESTACAO|INTIMACAO|INTIMA|NOTIFICACAO|NOTIFICA|AUTO DE INFRACAO|AUTUACAO|MULTA|GRU|DEBITO|APRESENTAR|COMPROVAR|REGULARIZAR|CUMPRIMENTO)/.test(norm)) {
    const m = /\b(\d{1,4})\s*dias?\b/i.exec(all); if (m) days = +m[1];
  }
  if (days <= 0) return null;
  let ob = tipo;
  if (!ob || !String(ob).trim() || ob === 'Publicação ANM') {
    if (/AUTO DE INFRACAO|AUTUACAO/.test(norm)) ob = 'Auto de infração / providência';
    else if (/PAGAMENTO|PAGAR|RECOLHIMENTO|RECOLHER|GRU|DEBITO/.test(norm)) ob = 'Pagamento / recolhimento';
    else if (/DEFESA/.test(norm)) ob = 'Apresentação de defesa';
    else if (/RECURSO/.test(norm)) ob = 'Interposição de recurso';
    else if (/EXIGENCIA/.test(norm)) ob = 'Cumprimento de exigência';
    else if (/MANIFESTACAO/.test(norm)) ob = 'Manifestação';
    else if (/APRESENTAR|APRESENTACAO/.test(norm)) ob = 'Apresentação de documentos/informações';
    else if (/NOTIFICA|INTIMA/.test(norm)) ob = 'Notificação / intimação ANM';
    else ob = 'Prazo ANM';
  }
  return { dias: days, obrigacao: ob };
}
export function tahReferencia(year, month) {
  const d = new Date(Date.UTC(year, month, 0)); // último dia do mês (month 1-12)
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return iso(d);
}

// chave semântica de obrigação automática
export function chaveAuto(s) {
  if (!s) return '';
  const origin = normalize(s.origem);
  const id = String(s.id ?? s.legacy_id ?? '');
  if (!/DOU|ANM|ALVARA/.test(origin) && !/^(ANM\||ALVARA_PESQUISA\|)/.test(id)) return '';
  const proc = digits(s.processo);
  if (proc.length < 10) return '';
  const desc = normalize(s.descricao);
  let kind = '';
  if (/TAH|TAXA ANUAL POR HECTARE/.test(desc)) kind = 'TAH';
  else if (/RELATORIO FINAL|RFP/.test(desc)) kind = 'RELATORIO';
  else if (/COMUNICAR INICIO|COMUNICACAO DE INICIO|INICIO DOS TRABALHOS/.test(desc)) kind = 'INICIO';
  if (!kind) return '';
  let ref = '';
  if (kind === 'TAH') {
    const m = /(?:EXERCICIO|TAH)\s*(?:DE|DO|ANO)?\s*(20\d{2})/.exec(desc);
    if (m) ref = m[1];
    if (!ref) { const m2 = /\|TAH\|(20\d{2})$/.exec(id); if (m2) ref = m2[1]; }
    if (!ref) return '';
  } else ref = 'ALVARA';
  return `${proc}|${kind}|${ref}`;
}

export class Regras {
  // base: {servicos:[], prazos:[], excluidos:[]} linhas do banco
  constructor(base) {
    this.servicos = base.servicos.map((s) => ({ ...s, _id: s.legacy_id || s.id }));
    this.prazos = base.prazos.slice();
    this.delIds = new Set(); this.delKeys = new Set();
    for (const e of base.excluidos) {
      if (e.colecao !== 'servicos' || !e.dados) continue;
      const d = e.dados;
      this.delIds.add(String(d.legacy_id || d.id || e.legacy_id || ''));
      const k = chaveAuto({ id: d.legacy_id || d.id, origem: d.origem, processo: d.processo, descricao: d.descricao });
      if (k) this.delKeys.add(k);
    }
    this.novosServ = []; this.novosPrazos = []; this.patches = [];
  }
  _existe(cand) {
    const k = chaveAuto(cand);
    if (!k) return false;
    if (this.servicos.some((s) => chaveAuto({ id: s._id, origem: s.origem, processo: s.processo, descricao: s.descricao }) === k)) return true;
    return this.delKeys.has(k);
  }
  _servicoPorChave(cand) {
    const k = chaveAuto(cand);
    return this.servicos.find((s) => chaveAuto({ id: s._id, origem: s.origem, processo: s.processo, descricao: s.descricao }) === k);
  }
  _addServ(s) {
    const row = { legacy_id: s.id, cliente_id: s.cliente_id ?? null, cliente_nome: s.cliente, processo: s.processo, descricao: s.descricao, prazo: s.prazo || null, origem: s.origem, responsavel: '', observacoes: s.observacoes || '', concluido: false, etapa: 'FAZER', criado_em: s.criadoEm || new Date().toISOString(), prazo_anm_legacy_id: '' };
    this.servicos.push({ ...row, _id: s.id }); this.novosServ.push(row);
    return this.servicos[this.servicos.length - 1];
  }
  _addPrazoAnm(pub, serv, kind) {
    if (!serv) return;
    const key = chaveAuto({ id: serv._id, origem: serv.origem, processo: serv.processo, descricao: serv.descricao });
    const eid = 'PRAZO|' + serv._id;
    for (const e of this.prazos) {
      if (e.legacy_id === eid) return;
      if (!key) continue;
      if (chaveAuto({ id: 'ANM|' + e.legacy_id, processo: e.processo, descricao: e.tipo, origem: 'DOU / ANM' }) === key) return;
    }
    if (serv.prazo_anm_legacy_id !== eid) {
      serv.prazo_anm_legacy_id = eid;
      if (serv.legacy_id && !this.novosServ.some((n) => n.legacy_id === serv.legacy_id)) this.patches.push({ tabela: 'servicos', legacy_id: serv.legacy_id, set: { prazo_anm_legacy_id: eid } });
      const nv = this.novosServ.find((n) => n.legacy_id === serv.legacy_id); if (nv) nv.prazo_anm_legacy_id = eid;
    }
    const due = serv.prazo ? String(serv.prazo).slice(0, 10) : '';
    let days = 0;
    if (due && pub.data) days = diffDays(pub.data, due);
    const row = { legacy_id: eid, publicacao_legacy_id: pub.legacy_id, data_publicacao: pub.data, cliente_nome: serv.cliente_nome, processo: serv.processo, prazo_dias: days, data_final: due || null, tipo: serv.descricao, cumprido: !!serv.concluido, status_manual: '' };
    this.prazos.push(row); this.novosPrazos.push(row);
  }
  _resolver(pub, cand, kind) {
    const k = chaveAuto(cand);
    if (!k) return;
    const ativo = this._servicoPorChave(cand);
    if (ativo) {
      if (!ativo.prazo && cand.prazo) {
        ativo.prazo = cand.prazo;
        if (ativo.legacy_id && !this.novosServ.some((n) => n.legacy_id === ativo.legacy_id)) this.patches.push({ tabela: 'servicos', legacy_id: ativo.legacy_id, set: { prazo: cand.prazo } });
      }
      this._addPrazoAnm(pub, ativo, kind);
      return;
    }
    // excluído continua excluído: só o prazo ANM
    this._addPrazoAnm(pub, { _id: cand.id, origem: cand.origem, processo: cand.processo, descricao: cand.descricao, prazo: cand.prazo, cliente_nome: cand.cliente, concluido: false, legacy_id: null }, kind);
  }
  _tah(pub, publishedIso, duration, base, proc) {
    let added = 0;
    if (duration <= 0) {
      const id = base + '|TAH|CONFERIR_VIGENCIA';
      if (!this.servicos.some((s) => s._id === id) && !this.delIds.has(id)) {
        this._addServ({ id, cliente: pub.cliente_nome, cliente_id: pub.cliente_id, processo: proc, descricao: `CONFERIR VIGÊNCIA DO ALVARÁ E CADASTRAR TAH ANUAL - PROCESSO ${proc} - CLIENTE ${pub.cliente_nome}`, prazo: '', origem: 'DOU / ALVARÁ DE PESQUISA / TAH', observacoes: `Prazo de vigência não identificado na publicação de ${pub.data}. Não foram geradas datas anuais de TAH. Conferir alvará e cadastrar manualmente as TAHs.`, criadoEm: pub.data + 'T00:00:00' });
        added++;
      }
      return added;
    }
    const d = parseIso(publishedIso);
    const first = d.getUTCMonth() + 1 <= 6;
    const month = first ? 7 : 1;
    for (let n = 1; n <= duration; n++) {
      const year = first ? d.getUTCFullYear() + n - 1 : d.getUTCFullYear() + n;
      const id = `${base}|TAH|${year}`;
      const existing = this.servicos.find((s) => s._id === id);
      if (existing) { this._addPrazoAnm(pub, existing, 'TAH'); continue; }
      const desc = `EMITIR TAH - EXERCÍCIO ${year}`;
      const deadline = tahReferencia(year, month);
      if (this._existe({ id, processo: proc, descricao: desc, origem: 'DOU / ALVARÁ DE PESQUISA' })) {
        this._resolver(pub, { id, cliente: pub.cliente_nome, processo: proc, descricao: desc, prazo: deadline, origem: 'DOU / ALVARÁ DE PESQUISA' }, 'TAH');
        continue;
      }
      const note = `TAH ${n} de ${duration} (vigência original). Data de referência: último dia de segunda a sexta de ${month}/${year}. CONFERIR FERIADOS E VENCIMENTO OFICIAL NO SISTEMA ANM; não equivale a confirmação bancária. A emissão não comprova pagamento. Publicação: ${pub.data}. Prorrogação ou extinção do título exige revisão.`;
      const s = this._addServ({ id, cliente: pub.cliente_nome, cliente_id: pub.cliente_id, processo: proc, descricao: `EMITIR TAH - EXERCÍCIO ${year} - PROCESSO ${proc} - CLIENTE ${pub.cliente_nome}`, prazo: deadline, origem: 'DOU / ALVARÁ DE PESQUISA / TAH', observacoes: note, criadoEm: pub.data + 'T00:00:00' });
      this._addPrazoAnm(pub, s, 'TAH');
      added++;
    }
    return added;
  }
  _rfpLavra(pub) {
    if (!rfpAprovado(pub)) return 0;
    if (/NOME PARCIAL/.test(pub.criterios || '')) return 0;
    const proc = String(pub.processo || '').trim();
    if (!proc || !pub.data) return 0;
    const pk = digits(proc);
    if (pk.length < 10) return 0;
    const id = `RFP_LAVRA|${pub.data}|${pk}|${normalize(pub.cliente_nome)}|REQ_LAVRA`;
    const desc = `APRESENTAR REQUERIMENTO DE LAVRA (PRAZO DE 1 ANO DA APROVAÇÃO DO RFP) - PROCESSO ${proc} - CLIENTE ${pub.cliente_nome}`;
    const date = addYears(pub.data, 1);
    const note = `Relatório Final de Pesquisa aprovado na publicação de ${pub.data}. O requerimento de lavra deve ser apresentado em até 1 ano da aprovação. CONFERIR a data de publicação e o texto do ato. ID: ${pub.legacy_id}`;
    const existing = this.servicos.find((s) => s._id === id);
    if (existing) { this._addPrazoAnm(pub, existing, 'REQ_LAVRA'); return 0; }
    if (this.delIds.has(id)) return 0;
    if (this._existe({ id, processo: proc, descricao: desc, origem: 'DOU / RFP APROVADO' })) { this._resolver(pub, { id, cliente: pub.cliente_nome, processo: proc, descricao: desc, prazo: date, origem: 'DOU / RFP APROVADO' }, 'REQ_LAVRA'); return 0; }
    const s = this._addServ({ id, cliente: pub.cliente_nome, cliente_id: pub.cliente_id, processo: proc, descricao: desc, prazo: date, origem: 'DOU / RFP APROVADO', observacoes: note, criadoEm: pub.data + 'T00:00:00' });
    this._addPrazoAnm(pub, s, 'REQ_LAVRA');
    return 1;
  }
  // pub: {legacy_id, data, cliente_nome, cliente_id, processo, tipo, fase, texto, criterios}
  alvara(pub) {
    if (!novoAlvaraPesquisa(pub)) return this._rfpLavra(pub);
    if (/NOME PARCIAL/.test(pub.criterios || '')) return 0;
    const proc = String(pub.processo || '').trim();
    if (!proc || !pub.data) return 0;
    const pk = digits(proc);
    if (pk.length < 10) return 0;
    const base = `ALVARA_PESQUISA|${pub.data}|${pk}|${normalize(pub.cliente_nome)}`;
    const duration = anosAlvara(pub.texto);
    const deadline = duration > 0 ? addYears(pub.data, duration) : '';
    const tasks = [
      { suffix: 'INICIO', description: `COMUNICAR INÍCIO DOS TRABALHOS DE PESQUISA - PROCESSO ${proc} - CLIENTE ${pub.cliente_nome}`, date: addDays(pub.data, 60), note: 'Prazo operacional de 60 dias a partir da publicação; conferir o marco legal e a data de vencimento antes do protocolo.' },
      { suffix: 'RELATORIO', description: `ELABORAR RELATÓRIO FINAL DE PESQUISA - PROCESSO ${proc} - CLIENTE ${pub.cliente_nome}`, date: deadline, note: duration > 0 ? `Vigência identificada na publicação: ${duration} ano(s). Data calculada desde a publicação; conferir o vencimento oficial do alvará e o prazo legal de entrega do relatório.` : 'PRAZO DO ALVARÁ NÃO IDENTIFICADO AUTOMATICAMENTE. Conferir publicação e informar o vencimento manualmente.' },
    ];
    let added = 0;
    for (const t of tasks) {
      const id = `${base}|${t.suffix}`;
      const existing = this.servicos.find((s) => s._id === id);
      if (existing) { this._addPrazoAnm(pub, existing, t.suffix); continue; }
      if (this._existe({ id, processo: proc, descricao: t.description, origem: 'DOU / ALVARÁ DE PESQUISA' })) { this._resolver(pub, { id, cliente: pub.cliente_nome, processo: proc, descricao: t.description, prazo: t.date, origem: 'DOU / ALVARÁ DE PESQUISA' }, t.suffix); continue; }
      const s = this._addServ({ id, cliente: pub.cliente_nome, cliente_id: pub.cliente_id, processo: proc, descricao: t.description, prazo: t.date, origem: 'DOU / ALVARÁ DE PESQUISA', observacoes: `${t.note} Publicação: ${pub.data}; ID: ${pub.legacy_id}`, criadoEm: pub.data + 'T00:00:00' });
      this._addPrazoAnm(pub, s, t.suffix);
      added++;
    }
    added += this._tah(pub, pub.data, duration, base, proc);
    return added;
  }
  // exigência genérica com prazo em dias
  exigencia(pub) {
    if (novoAlvaraPesquisa(pub)) return;
    const pi = infoPrazo(pub.texto, pub.tipo);
    if (!pi) return;
    const eid = `${pub.data}|${pub.processo}|${pi.dias}|${pub.cliente_nome}|${normalize(pi.obrigacao)}`;
    if (this.prazos.some((p) => p.legacy_id === eid)) return;
    const final = addDays(pub.data, pi.dias);
    const row = { legacy_id: eid, publicacao_legacy_id: pub.legacy_id, data_publicacao: pub.data, cliente_nome: pub.cliente_nome, processo: pub.processo, prazo_dias: pi.dias, data_final: final, tipo: pi.obrigacao, cumprido: false, status_manual: '' };
    this.prazos.push(row); this.novosPrazos.push(row);
    const sid = 'ANM|' + eid;
    if (this.servicos.some((s) => s._id === sid) || this.delIds.has(sid)) return;
    const cand = { id: sid, cliente: pub.cliente_nome, processo: pub.processo, descricao: pi.obrigacao, origem: 'DOU / ANM' };
    if (this._existe(cand)) return;
    const s = this._addServ({ ...cand, cliente_id: pub.cliente_id, prazo: final, observacoes: '', criadoEm: pub.data + 'T00:00:00' });
    s.prazo_anm_legacy_id = eid;
    const nv = this.novosServ[this.novosServ.length - 1]; nv.prazo_anm_legacy_id = eid;
  }
}
