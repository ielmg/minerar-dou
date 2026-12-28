// Cliente mínimo do Supabase (REST/PostgREST), sem dependências
export class Db {
  constructor(url, key) { this.url = url.replace(/\/$/, '') + '/rest/v1'; this.h = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }; }
  async _f(path, opt = {}) {
    const r = await fetch(this.url + path, { ...opt, headers: { ...this.h, ...(opt.headers || {}) } });
    const t = await r.text();
    if (!r.ok) throw new Error(`Banco ${r.status}: ${t.slice(0, 300)}`);
    return t ? JSON.parse(t) : null;
  }
  async todos(tabela, cols = '*', filtro = '') {
    const out = []; const pg = 1000;
    for (let i = 0; ; i += pg) {
      const rows = await this._f(`/${tabela}?select=${cols}${filtro}&order=id`, { headers: { Range: `${i}-${i + pg - 1}`, 'Range-Unit': 'items' } });
      out.push(...rows); if (rows.length < pg) break;
    }
    return out;
  }
  async inserir(tabela, rows, conflito) {
    for (let i = 0; i < rows.length; i += 200) {
      const lote = rows.slice(i, i + 200);
      await this._f(`/${tabela}${conflito ? '?on_conflict=' + conflito : ''}`, { method: 'POST', body: JSON.stringify(lote), headers: { Prefer: conflito ? 'resolution=ignore-duplicates,return=minimal' : 'return=minimal' } });
    }
  }
  async atualizar(tabela, filtro, set) { await this._f(`/${tabela}?${filtro}`, { method: 'PATCH', body: JSON.stringify(set), headers: { Prefer: 'return=minimal' } }); }
  async um(tabela, filtro) { const r = await this._f(`/${tabela}?${filtro}&limit=1`); return r[0] || null; }
}
