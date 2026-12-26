// Regras puras: sem DOM e sem banco. Datas são sempre 'AAAA-MM-DD' no horário local.
export const hojeISO = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const utc = iso => Date.parse(iso + 'T00:00:00Z');
export const ehData = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(utc(s)) && new Date(utc(s)).toISOString().slice(0, 10) === s;
export const addDias = (iso, n) => new Date(utc(iso) + n * 864e5).toISOString().slice(0, 10);
export const diaSemana = iso => new Date(utc(iso)).getUTCDay(); // 0 = domingo
export const segundaDe = iso => addDias(iso, -((diaSemana(iso) + 6) % 7));
export const diasDaSemana = seg => Array.from({ length: 7 }, (_, i) => addDias(seg, i));

export function semanaDoPlano(plano, iso) {
  const { inicio, fim } = plano.periodo;
  const seg = segundaDe(iso), base = segundaDe(inicio);
  const total = Math.round((utc(segundaDe(fim)) - utc(base)) / 6048e5) + 1;
  const n = Math.round((utc(seg) - utc(base)) / 6048e5) + 1;
  return { n, total, dentro: n >= 1 && n <= total };
}

export function lerNumero(texto, { min = 0, max = Infinity, inteiro = false } = {}) {
  const t = String(texto).trim().replace(',', '.');
  if (t === '') return { ok: true, valor: null };
  if (!/^\d+\.?\d*$|^\.\d+$/.test(t)) return { ok: false };
  const v = Number(t);
  if (v < min || v > max || (inteiro && !Number.isInteger(v))) return { ok: false };
  return { ok: true, valor: v };
}

const naSemana = (seg, itens) => itens.filter(x => x.data >= seg && x.data <= addDias(seg, 6));
export const sessoesDaSemana = (sessoes, iso) =>
  naSemana(segundaDe(iso), sessoes).sort((a, b) => a.data.localeCompare(b.data) || a.criadaEm - b.criadaEm);

// Primeiro treino da ficha ainda não concluído na semana; null = todos feitos.
export function proximoTreino(plano, sessoes, iso) {
  const feitos = new Set(sessoesDaSemana(sessoes, iso).filter(s => s.status === 'concluida').map(s => s.treino));
  return Object.keys(plano.ficha).find(l => !feitos.has(l)) ?? null;
}

const temSerie = it => it.series.some(s => s.valor != null);
export const emCurso = s => s.status === 'andamento' && s.exercicios.some(temSerie);
const maisRecente = (a, b) => b.data.localeCompare(a.data) || b.criadaEm - a.criadaEm;

// Prefere o mesmo treino; se não houver, usa outro treino só como referência de carga.
export function ultimaVez(sessoes, atual, exercicioId, variacao = null) {
  const antes = sessoes
    .filter(s => s.id !== atual.id && (s.data < atual.data || (s.data === atual.data && s.criadaEm < atual.criadaEm)))
    .sort(maisRecente);
  for (const mesmo of [true, false]) {
    for (const s of antes) {
      if ((s.treino === atual.treino) !== mesmo) continue;
      const item = s.exercicios.find(i => i.exercicioId === exercicioId && (i.variacao ?? null) === variacao && temSerie(i));
      if (item) return { data: s.data, treino: s.treino, mesmoTreino: mesmo, item };
    }
  }
  return null;
}

export function bateuTopo(item, alvo = item.alvo) {
  const feitas = item.series.filter(s => s.valor != null);
  return feitas.length >= alvo.series && feitas.every(s => s.valor >= alvo.max);
}

export const opcoesDoSlot = (plano, treino, slot) => {
  const p = plano.ficha[treino]?.[slot];
  return p ? [p, ...(p.alternativas ?? [])] : [];
};

export function montarItem(sessoes, sessao, slot, opcao, variacao = null) {
  const ult = ultimaVez(sessoes, sessao, opcao.ex, variacao);
  const cargas = ult ? ult.item.series.filter(s => s.valor != null).map(s => s.carga) : [];
  return {
    slot, exercicioId: opcao.ex, variacao,
    alvo: { series: opcao.series, min: opcao.min, max: opcao.max },
    series: Array.from({ length: opcao.series }, (_, i) => ({ carga: cargas[i] ?? cargas.at(-1) ?? null, valor: null })),
  };
}

export function criarSessao(plano, sessoes, treino, data, id, criadaEm) {
  const s = { id, data, treino, status: 'andamento', criadaEm, exercicios: [] };
  const anterior = sessoes.filter(x => x.treino === treino && x.data <= data).sort(maisRecente)[0];
  s.exercicios = plano.ficha[treino].map((p, slot) => {
    const antes = anterior?.exercicios.find(i => i.slot === slot);
    const opcao = opcoesDoSlot(plano, treino, slot).find(o => o.ex === antes?.exercicioId) ?? p;
    const vars = plano.exercicios[opcao.ex].variacoes;
    const variacao = vars ? (antes?.exercicioId === opcao.ex && vars.includes(antes.variacao) ? antes.variacao : vars[0]) : null;
    return montarItem(sessoes, s, slot, opcao, variacao);
  });
  return s;
}

const media = v => v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;

export function resumoSemana(plano, { dias, sessoes, medidas }, seg, hoje) {
  const m = plano.metas;
  const datas = diasDaSemana(seg), passadas = datas.filter(d => d <= hoje);
  const semana = sessoesDaSemana(sessoes, seg);
  const concluidas = semana.filter(s => s.status === 'concluida');
  const comTreino = new Set(concluidas.map(s => s.data));
  const ds = naSemana(seg, dias), ms = naSemana(seg, medidas).sort((a, b) => a.data.localeCompare(b.data));
  const semAcademia = passadas.filter(d => !comTreino.has(d));
  const sonos = ds.map(d => d.sono).filter(v => v != null);
  const pesos = ms.map(d => d.peso).filter(v => v != null);
  const n = Math.min(Math.max(concluidas.length, m.treinosMin), m.treinosIdeal);
  return {
    treinos: concluidas.length, emAberto: semana.filter(emCurso).length,
    dieta: ds.filter(d => d.dieta === 'segui' || d.dieta === 'livre').length,
    livres: ds.filter(d => d.dieta === 'livre').length,
    caminhada: ds.reduce((t, d) => t + (d.caminhada ?? 0), 0),
    metaCaminhada: n * m.caminhadaDiaTreino + m.caminhadasExtras * m.caminhadaExtra,
    passos: ds.filter(d => semAcademia.includes(d.data) && d.passos >= m.passos).length,
    diasPassos: semAcademia.length,
    noites: sonos.filter(v => v >= m.sono).length, noitesRegistradas: sonos.length, sonoMedio: media(sonos),
    pesagens: pesos.length, pesoMedio: media(pesos),
    cintura: ms.findLast(x => x.cintura != null)?.cintura ?? null,
    quadril: ms.findLast(x => x.quadril != null)?.quadril ?? null,
    comecou: passadas.length > 0,
  };
}

// Uma medida programada fica disponível por 7 dias; depois passa para a próxima.
export function proximaMedida(plano, medidas, hoje) {
  return plano.metas.medidas.find(d => addDias(d, 6) >= hoje &&
    !(medidas.some(m => m.cintura != null && m.data >= d && m.data <= addDias(d, 6)) &&
      medidas.some(m => m.quadril != null && m.data >= d && m.data <= addDias(d, 6)))) ?? null;
}

// Pendente do domingo até o próximo backup.
export function backupPendente({ dias, sessoes, medidas }, ultimo, hoje) {
  const domingo = addDias(hoje, -diaSemana(hoje));
  return [...dias, ...sessoes, ...medidas].some(x => x.data <= domingo) && !(ultimo && ultimo >= domingo);
}

// ---------- Validação de arquivos importados ----------
const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const numOuNull = x => x == null || (typeof x === 'number' && Number.isFinite(x) && x >= 0);
const texto = x => typeof x === 'string';
const pos = x => Number.isInteger(x) && x > 0;

export function planoValido(p) {
  if (!obj(p) || p.tipo !== 'rotina-plano' || p.versao !== 1) return false;
  const nums = ['treinosMin', 'treinosIdeal', 'dietaDias', 'caminhadaDiaTreino', 'caminhadaExtra', 'caminhadasExtras', 'passos', 'sono', 'pesagens'];
  const okEx = i => obj(i) && obj(p.exercicios[i.ex]) && pos(i.series) && i.series <= 20 && pos(i.min) && pos(i.max) && i.min <= i.max &&
    (i.alternativas === undefined || (Array.isArray(i.alternativas) && i.alternativas.every(okEx)));
  return obj(p.periodo) && ehData(p.periodo.inicio) && ehData(p.periodo.fim) && p.periodo.inicio <= p.periodo.fim &&
    Array.isArray(p.diasDescanso) && obj(p.metas) && nums.every(k => Number.isFinite(p.metas[k])) &&
    ehData(p.metas.pesarComidaAte) && Array.isArray(p.metas.medidas) && p.metas.medidas.every(ehData) &&
    obj(p.exercicios) && Object.values(p.exercicios).every(e => obj(e) && texto(e.nome) && ['reps', 'seg', 'min'].includes(e.medida) &&
      (e.variacoes === undefined || (Array.isArray(e.variacoes) && e.variacoes.length && e.variacoes.every(texto)))) &&
    obj(p.ficha) && Object.keys(p.ficha).length > 0 &&
    Object.values(p.ficha).every(l => Array.isArray(l) && l.length && l.every(okEx)) &&
    obj(p.dieta) && Array.isArray(p.dieta.refeicoes) &&
    p.dieta.refeicoes.every(r => obj(r) && texto(r.nome) && Array.isArray(r.itens) && r.itens.every(texto) &&
      (r.detalhes === undefined || (Array.isArray(r.detalhes) && r.detalhes.every(d => d === null || (obj(d) &&
        [d.trocas, d.opcoes].every(l => l === undefined || (Array.isArray(l) && l.every(texto))))))));
}

export function backupValido(b) {
  if (!obj(b) || b.tipo !== 'rotina-backup' || b.versao !== 1 || !obj(b.dados)) return false;
  const d = b.dados;
  if (!['dias', 'sessoes', 'medidas', 'semanas', 'meses'].every(k => Array.isArray(d[k]) && d[k].every(obj))) return false;
  return (d.plano === null || planoValido(d.plano)) &&
    d.dias.every(x => ehData(x.data) && [null, undefined, 'segui', 'livre', 'saiu'].includes(x.dieta) && numOuNull(x.passos) && numOuNull(x.caminhada) && numOuNull(x.sono) && (x.nota == null || texto(x.nota))) &&
    d.medidas.every(x => ehData(x.data) && numOuNull(x.peso) && numOuNull(x.cintura) && numOuNull(x.quadril)) &&
    d.semanas.every(x => ehData(x.segunda) && (x.nota == null || texto(x.nota))) && d.meses.every(x => /^\d{4}-\d{2}$/.test(x.mes)) &&
    d.sessoes.every(s => texto(s.id) && ehData(s.data) && texto(s.treino) && Number.isFinite(s.criadaEm) &&
      ['andamento', 'concluida'].includes(s.status) && Array.isArray(s.exercicios) &&
      s.exercicios.every(i => obj(i) && texto(i.exercicioId) && Number.isInteger(i.slot) && obj(i.alvo) && pos(i.alvo.series) && pos(i.alvo.min) && pos(i.alvo.max) &&
        Array.isArray(i.series) && i.series.every(r => obj(r) && numOuNull(r.carga) && numOuNull(r.valor))));
}

// ---------- Gráficos: um ponto por semana do plano ----------
export const semanasDoPlano = plano => {
  const base = segundaDe(plano.periodo.inicio);
  return Array.from({ length: semanaDoPlano(plano, plano.periodo.fim).n }, (_, i) => addDias(base, 7 * i));
};
export const pontosPeso = (plano, medidas) => semanasDoPlano(plano).flatMap((seg, i) => {
  const v = naSemana(seg, medidas).map(m => m.peso).filter(x => x != null);
  return v.length ? [{ n: i + 1, valor: media(v), pesagens: v.length }] : [];
});
export const pontosCintura = (plano, medidas) => semanasDoPlano(plano).flatMap((seg, i) => {
  const m = naSemana(seg, medidas).filter(x => x.cintura != null).sort((a, b) => a.data.localeCompare(b.data)).at(-1);
  return m ? [{ n: i + 1, valor: m.cintura, data: m.data }] : [];
});
// Maior carga da semana. Variações (máquina/livre) ficam separadas: as cargas não se comparam.
export const chaveCarga = i => `${i.exercicioId}|${i.variacao ?? ''}`;
const seriesComCarga = i => i.series.filter(s => s.valor != null && s.carga != null);
export function pontosCarga(plano, sessoes, chave) {
  return semanasDoPlano(plano).flatMap((seg, n) => {
    let m = null;
    for (const s of naSemana(seg, sessoes)) for (const i of s.exercicios) {
      if (chaveCarga(i) !== chave) continue;
      for (const r of seriesComCarga(i)) if (!m || r.carga > m.valor || (r.carga === m.valor && r.valor > m.reps)) m = { n: n + 1, valor: r.carga, reps: r.valor, treino: s.treino, data: s.data };
    }
    return m ? [m] : [];
  });
}
export function opcoesCarga(plano, sessoes) {
  const fim = addDias(semanasDoPlano(plano).at(-1), 6), v = new Map();
  for (const s of sessoes) if (s.data >= segundaDe(plano.periodo.inicio) && s.data <= fim)
    for (const i of s.exercicios) if (seriesComCarga(i).length) v.set(chaveCarga(i), { chave: chaveCarga(i), exercicioId: i.exercicioId, variacao: i.variacao });
  return [...v.values()];
}
// Faixa mínima evita que uma oscilação pequena pareça uma grande mudança.
export function escala(valores, faixaMinima) {
  let min = Math.min(...valores), max = Math.max(...valores);
  const falta = faixaMinima - (max - min);
  if (falta > 0) { min -= falta / 2; max += falta / 2; }
  if (min < 0) { max -= min; min = 0; }
  const passo = [0.5, 1, 2, 5, 10, 20, 50, 100].find(p => (max - min) / p <= 4) ?? 200;
  const de = Math.floor(min / passo) * passo, ate = Math.ceil(max / passo) * passo;
  return { min: de, max: ate, marcas: Array.from({ length: Math.round((ate - de) / passo) + 1 }, (_, i) => de + i * passo) };
}
