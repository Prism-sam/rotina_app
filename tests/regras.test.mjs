import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/regras.js';

const plano = {
  tipo: 'rotina-plano', versao: 1, periodo: { inicio: '2027-01-04', fim: '2027-02-28' }, diasDescanso: [3],
  metas: { treinosMin: 4, treinosIdeal: 5, dietaDias: 6, caminhadaDiaTreino: 30, caminhadaExtra: 45, caminhadasExtras: 2, passos: 8000, sono: 7, pesagens: 3, pesarComidaAte: '2027-01-17', medidas: ['2027-01-04', '2027-01-18'] },
  exercicios: { x: { nome: 'X', medida: 'reps', carga: true }, y: { nome: 'Y', medida: 'reps', carga: true } },
  ficha: { A: [{ ex: 'x', series: 2, min: 8, max: 12, alternativas: [{ ex: 'y', series: 2, min: 12, max: 15 }] }], B: [{ ex: 'x', series: 2, min: 6, max: 8 }], C: [{ ex: 'y', series: 1, min: 8, max: 8 }], D: [{ ex: 'y', series: 1, min: 8, max: 8 }], E: [{ ex: 'x', series: 1, min: 8, max: 8 }] },
  dieta: { refeicoes: [] },
};
let id = 0;
const S = (data, treino, valores = [], carga = 10, status = 'concluida', ex = 'x') => {
  const s = R.criarSessao(plano, [], treino, data, String(++id), id);
  s.status = status; s.exercicios[0].exercicioId = ex;
  s.exercicios[0].series.forEach((r, i) => { r.carga = carga; r.valor = valores[i] ?? null; });
  return s;
};
const semana = { dias: [], sessoes: [], medidas: [] };

test('datas e semanas', () => {
  assert.equal(R.segundaDe('2027-01-10'), '2027-01-04');
  assert.deepEqual(R.semanaDoPlano(plano, '2027-02-28'), { n: 8, total: 8, dentro: true });
  assert.equal(R.semanaDoPlano(plano, '2027-01-03').dentro, false);
  assert.equal(R.ehData('2027-02-30'), false);
});
test('sequência segue de onde parou e recomeça na segunda', () => {
  const s = [S('2027-01-05', 'A'), S('2027-01-07', 'B', [], 0, 'andamento')];
  assert.equal(R.proximoTreino(plano, s, '2027-01-04'), 'B');
  assert.equal(R.proximoTreino(plano, s, '2027-01-11'), 'A');
  assert.equal(R.proximoTreino(plano, ['A', 'B', 'C', 'D', 'E'].map(l => S('2027-01-05', l)), '2027-01-09'), null);
});
test('última vez prefere o mesmo treino', () => {
  const a = S('2027-01-04', 'A', [12, 12]), b = S('2027-01-05', 'B', [8, 8]);
  assert.equal(R.ultimaVez([a, b], S('2027-01-11', 'A'), 'x').treino, 'A');
  assert.equal(R.ultimaVez([b], S('2027-01-11', 'A'), 'x').mesmoTreino, false);
  assert.equal(R.ultimaVez([a], S('2027-01-03', 'A'), 'x'), null);
});
test('topo exige todas as séries', () => {
  assert.equal(R.bateuTopo(S('2027-01-04', 'A', [12, 13]).exercicios[0]), true);
  assert.equal(R.bateuTopo(S('2027-01-04', 'A', [12, 11]).exercicios[0]), false);
  assert.equal(R.bateuTopo(S('2027-01-04', 'A', [12]).exercicios[0]), false);
});
test('nova sessão traz a carga e a alternativa anteriores', () => {
  const n = R.criarSessao(plano, [S('2027-01-04', 'A', [12, 12], 22.5, 'concluida', 'y')], 'A', '2027-01-11', 'n', 999);
  assert.equal(n.exercicios[0].exercicioId, 'y');
  assert.deepEqual(n.exercicios[0].series, [{ carga: 22.5, valor: null }, { carga: 22.5, valor: null }]);
});
test('metas da semana', () => {
  const quatro = ['A', 'B', 'C', 'D'].map((l, i) => S(R.addDias('2027-01-04', i), l));
  const dados = { sessoes: quatro, dias: [{ data: '2027-01-04', dieta: 'livre', passos: 9000, sono: 7 }, { data: '2027-01-09', dieta: 'saiu', passos: 8000, caminhada: 45, sono: 6 }], medidas: [{ data: '2027-01-04', peso: 50 }, { data: '2027-01-06', peso: 51 }] };
  const r = R.resumoSemana(plano, dados, '2027-01-04', '2027-01-10');
  assert.deepEqual([r.metaCaminhada, r.dieta, r.passos, r.diasPassos, r.noites, r.pesoMedio], [210, 1, 1, 3, 1, 50.5]);
  dados.sessoes.push(S('2027-01-08', 'E'));
  assert.equal(R.resumoSemana(plano, dados, '2027-01-04', '2027-01-10').metaCaminhada, 240);
});
test('medidas programadas', () => {
  assert.equal(R.proximaMedida(plano, [], '2027-01-06'), '2027-01-04');
  assert.equal(R.proximaMedida(plano, [{ data: '2027-01-05', cintura: 60, quadril: 90 }], '2027-01-06'), '2027-01-18');
});
test('backup pendente a partir do domingo', () => {
  const d = { ...semana, dias: [{ data: '2027-01-04' }] };
  assert.equal(R.backupPendente(d, null, '2027-01-09'), false);
  assert.equal(R.backupPendente(d, null, '2027-01-10'), true);
  assert.equal(R.backupPendente(d, '2027-01-10', '2027-01-12'), false);
});
test('números e validação', () => {
  assert.equal(R.lerNumero('57,5').valor, 57.5);
  assert.equal(R.lerNumero('abc').ok, false);
  assert.equal(R.lerNumero('').valor, null);
  assert.equal(R.planoValido(plano), true);
  assert.equal(R.planoValido({ ...plano, ficha: {} }), false);
  const b = { tipo: 'rotina-backup', versao: 1, dados: { ...semana, sessoes: [S('2027-01-04', 'A', [1])], semanas: [], meses: [], plano } };
  assert.equal(R.backupValido(b), true);
  b.dados.dias = [{ data: 'x' }];
  assert.equal(R.backupValido(b), false);
});
test('pontos dos gráficos', () => {
  const med = [{ data: '2027-01-04', peso: 50, cintura: 60 }, { data: '2027-01-10', peso: 51 }, { data: '2027-02-28', cintura: 59 }, { data: '2026-12-30', peso: 80 }];
  assert.deepEqual(R.pontosPeso(plano, med), [{ n: 1, valor: 50.5, pesagens: 2 }]);
  assert.deepEqual(R.pontosCintura(plano, med).map(p => [p.n, p.valor]), [[1, 60], [8, 59]]);
  const ss = [S('2027-01-04', 'A', [12, 10], 20), S('2027-01-05', 'B', [6], 30), S('2027-01-12', 'A', [], 90)];
  assert.deepEqual(R.pontosCarga(plano, ss, 'x|').map(p => [p.n, p.valor, p.reps, p.treino]), [[1, 30, 6, 'B']]);
  assert.equal(R.opcoesCarga(plano, ss).length, 1);
});
test('escala cobre os valores e tem faixa mínima', () => {
  for (const [v, f] of [[[50.5], 2], [[2], 10], [[20, 82.5], 10], [[60, 61.2], 4]]) {
    const e = R.escala(v, f);
    assert.ok(e.min >= 0 && e.min <= Math.min(...v) && e.max >= Math.max(...v) && e.max - e.min >= f && e.marcas.length <= 6, JSON.stringify(e));
  }
});
test('treino aberto sem séries não conta como em curso', () => {
  assert.equal(R.emCurso(S('2027-01-04', 'A', [], 10, 'andamento')), false);
  assert.equal(R.emCurso(S('2027-01-04', 'A', [8], 10, 'andamento')), true);
  assert.equal(R.emCurso(S('2027-01-04', 'A', [8])), false);
});
test('substituições são validadas', () => {
  const com = detalhes => R.planoValido({ ...plano, dieta: { refeicoes: [{ nome: 'R', itens: ['a'], detalhes }] } });
  assert.equal(com([{ trocas: ['b'] }]), true);
  assert.equal(com([null]), true);
  assert.equal(com([{ trocas: 'b' }]), false);
});
