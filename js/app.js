import * as R from './regras.js';
import * as db from './db.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n, casas = 1) => n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: casas });
const campo = n => n == null ? '' : String(n).replace('.', ',');
const quando = (iso, op) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', op);
const curta = iso => quando(iso, { day: '2-digit', month: '2-digit' });
const DIAS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const UNID = { reps: 'reps', seg: 's', min: 'min' };

const CAMPOS = {
  dias: { passos: { max: 200000, inteiro: true }, caminhada: { max: 1440, inteiro: true } },
  medidas: { peso: { min: 20, max: 400 }, cintura: { min: 30, max: 300 }, quadril: { min: 30, max: 300 } },
};

let D;                       // dados em memória, espelho do banco
let hoje = R.hojeISO();
const E = { aba: 'hoje', data: hoje, semana: R.segundaDe(hoje), sessao: null, aberto: 0, secao: 'dieta', letra: null, graf: 'peso', carga: null };
let persistente = null, escritas = 0, fila = Promise.resolve();

// ---------- Dados ----------
const plano = () => D.plano[0]?.valor ?? null;
const conf = k => D.config.find(c => c.chave === k)?.valor ?? null;
const achar = (store, chave, v) => D[store].find(x => x[chave] === v);
const dia = (d = E.data) => achar('dias', 'data', d) ?? { data: d };
const medida = (d = E.data) => achar('medidas', 'data', d) ?? { data: d };
const sessao = () => achar('sessoes', 'id', E.sessao);
const nomeEx = id => plano().exercicios[id]?.nome ?? id;

function enfileirar(fn) {
  escritas++;
  fila = fila.then(fn).catch(e => { console.error(e); avisar('Não foi possível salvar. Exporte um backup e reabra o app.'); });
  return fila;
}
function salvar(store, chave, reg, vazioSe = () => false) {
  const i = D[store].findIndex(x => x[chave] === reg[chave]);
  if (vazioSe(reg)) {
    if (i >= 0) D[store].splice(i, 1);
    return enfileirar(() => db.apagar(store, reg[chave]));
  }
  if (i >= 0) D[store][i] = reg; else D[store].push(reg);
  const copia = structuredClone(reg);
  return enfileirar(() => db.gravar(store, copia));
}
const vazio = chave => r => Object.entries(r).every(([k, v]) => k === chave || v == null || v === '' || v === false);
const mudarDia = m => salvar('dias', 'data', { ...dia(), ...m }, vazio('data'));
const mudarMedida = m => salvar('medidas', 'data', { ...medida(), ...m }, vazio('data'));
const mudarSemana = m => salvar('semanas', 'segunda', { ...(achar('semanas', 'segunda', E.semana) ?? { segunda: E.semana }), ...m }, vazio('segunda'));
const salvarSessao = s => salvar('sessoes', 'id', s);
const salvarConf = (chave, valor) => salvar('config', 'chave', { chave, valor });

function avisar(t, acao) {
  const el = $('#aviso');
  el.innerHTML = `<span>${esc(t)}</span>${acao ? `<button data-acao="${acao.id}">${esc(acao.texto)}</button>` : ''}`;
  el.hidden = false;
  clearTimeout(avisar.t);
  if (!acao) avisar.t = setTimeout(() => { el.hidden = true; }, 4500);
}

// ---------- Telas ----------
const entrada = (store, nome, valor, rotulo, un, extra = '') =>
  `<label class="linha"><span>${rotulo}${extra ? `<small>${extra}</small>` : ''}</span>
   <span class="medida"><input data-num="${store}.${nome}" inputmode="${CAMPOS[store][nome].inteiro ? 'numeric' : 'decimal'}" autocomplete="off" value="${campo(valor)}" placeholder="—"><i>${un}</i></span></label>`;

function cabecalhoData(titulo) {
  const s = R.semanaDoPlano(plano(), E.data);
  const nome = quando(E.data, { weekday: 'short', day: 'numeric', month: 'short' }).replaceAll('.', '');
  const faixa = R.diasDaSemana(R.segundaDe(E.data)).map(d => {
    const t = D.sessoes.find(x => x.data === d && x.status === 'concluida');
    const reg = achar('dias', 'data', d) || achar('medidas', 'data', d);
    return `<button data-acao="data" data-v="${d}" ${d > hoje ? 'disabled' : ''} ${d === E.data ? 'aria-current="date"' : ''}
      class="${t ? 'treinou' : reg ? 'registrou' : ''}" aria-label="${esc(quando(d, { weekday: 'long', day: 'numeric' }))}${t ? `, treino ${esc(t.treino)}` : ''}">
      <small>${DIAS[R.diaSemana(d)]}</small><b>${t ? esc(t.treino) : Number(d.slice(8))}</b></button>`;
  }).join('');
  return `<header class="topo"><button class="seta" data-acao="data" data-v="${R.addDias(E.data, -1)}" aria-label="Dia anterior">‹</button>
    <div><h1>${titulo ?? (E.data === hoje ? 'Hoje' : esc(nome))}</h1><p>${titulo || E.data === hoje ? esc(nome) + ' · ' : ''}${s.dentro ? `semana ${s.n} de ${s.total}` : s.n < 1 ? `começa em ${curta(plano().periodo.inicio)}` : 'depois do plano'}</p></div>
    <button class="seta" data-acao="data" data-v="${R.addDias(E.data, 1)}" ${E.data >= hoje ? 'disabled' : ''} aria-label="Próximo dia">›</button></header>
    <nav class="faixa" aria-label="Dias da semana">${faixa}</nav>`;
}

function cartaoTreino() {
  const p = plano();
  const doDia = D.sessoes.filter(s => s.data === E.data).sort((a, b) => b.criadaEm - a.criadaEm);
  const feito = doDia.find(s => s.status === 'concluida');
  const aberta = R.sessoesDaSemana(D.sessoes, E.data).findLast(R.emCurso);
  const cx = (rot, tit, sub, acao) => `<section class="cartao treino"><div><h2>${rot}</h2><strong>${tit}</strong><p>${sub}</p></div>${acao}</section>`;
  if (aberta) return cx('Treino da vez', `Treino ${esc(aberta.treino)}`, `${aberta.exercicios.filter(completo).length} de ${aberta.exercicios.length} exercícios completos`, `<button class="principal" data-acao="abrir" data-v="${esc(aberta.id)}">Continuar</button>`);
  if (feito) return cx('Treino do dia', `Treino ${esc(feito.treino)} feito`, `${feito.exercicios.filter(completo).length} de ${feito.exercicios.length} exercícios completos`, `<button data-acao="abrir" data-v="${esc(feito.id)}">Ver</button>`);
  const l = R.proximoTreino(p, D.sessoes, E.data);
  if (p.diasDescanso.includes(R.diaSemana(E.data))) return cx('Treino', 'Descanso', l ? `Próximo da sequência: ${esc(l)}` : 'Semana de treinos completa', '<button data-acao="aba" data-v="treino">Registrar</button>');
  if (!l) return cx('Treino', 'Semana completa', 'Todos os treinos da ficha feitos', '<button data-acao="aba" data-v="treino">Ver</button>');
  return cx('Treino da vez', `Treino ${esc(l)}`, `${p.ficha[l].length} exercícios`, `<button class="principal" data-acao="iniciar" data-v="${esc(l)}">Começar</button>`);
}

const lembreteBackup = () => R.backupPendente(D, conf('ultimoBackup'), hoje)
  ? `<section class="cartao aviso-backup"><p><strong>Backup da semana</strong><br>Guarde uma cópia fora do celular.</p><button data-acao="exportar">Exportar</button></section>` : '';

const TELAS = {
  hoje() {
    const p = plano(), d = dia(), m = p.metas;
    const treinou = D.sessoes.some(s => s.data === E.data && s.status === 'concluida');
    const medir = R.proximaMedida(p, D.medidas, hoje);
    const op = (v, t) => `<button data-acao="dieta" data-v="${v}" aria-pressed="${d.dieta === v}">${t}</button>`;
    const chip = v => `<button data-acao="caminhada" data-v="${v}" aria-pressed="${d.caminhada === v}">${v}</button>`;
    return cabecalhoData() + cartaoTreino() + `
    <section class="cartao"><h2>Dieta</h2>
      <div class="opcoes tres">${op('segui', 'Segui')}${op('livre', 'Refeição livre planejada')}${op('saiu', 'Saí do plano')}</div>
      ${E.data >= p.periodo.inicio && E.data <= m.pesarComidaAte ? `<label class="linha"><span>Pesei a comida</span><input type="checkbox" data-check="pesei" ${d.pesei ? 'checked' : ''}></label>` : ''}
      <input class="nota" data-texto="nota" maxlength="500" aria-label="Nota sobre a dieta" placeholder="Nota (opcional)" value="${esc(d.nota)}">
      <button class="texto" data-acao="verDieta">Ver refeições do plano ›</button></section>
    <section class="cartao"><h2>Movimento e sono</h2>
      ${entrada('dias', 'caminhada', d.caminhada, 'Caminhada', 'min')}
      <div class="opcoes chips" role="group" aria-label="Atalhos de caminhada em minutos">${[...new Set([m.caminhadaDiaTreino, m.caminhadaExtra])].map(chip).join('')}</div>
      ${entrada('dias', 'passos', d.passos, 'Passos', '', treinou ? '' : `meta de ${fmt(m.passos)} sem academia`)}
      <div class="linha"><span>Sono<small>da última noite</small></span><span class="passo"><button data-acao="sono" data-v="-0.5" aria-label="Menos meia hora">−</button><output>${d.sono == null ? '—' : fmt(d.sono) + ' h'}</output><button data-acao="sono" data-v="0.5" aria-label="Mais meia hora">+</button></span></div></section>
    <section class="cartao"><h2>Corpo</h2>${entrada('medidas', 'peso', medida().peso, 'Peso', 'kg', 'opcional')}
      ${E.data === hoje && medir && medir <= hoje ? `<button class="texto" data-acao="aba" data-v="corpo">Medir cintura e quadril (${curta(medir)}) ›</button>` : ''}</section>
    ${lembreteBackup()}`;
  },

  treino() {
    const s = sessao();
    if (s) return telaSessao(s);
    const p = plano(), sem = R.sessoesDaSemana(D.sessoes, E.data), vez = R.proximoTreino(p, D.sessoes, E.data);
    return cabecalhoData('Treino') + `<section class="lista">${Object.entries(p.ficha).map(([l, ex]) => {
      const f = sem.findLast(x => x.treino === l && (x.status === 'concluida' || R.emCurso(x))), feito = f?.status === 'concluida';
      const sub = feito ? `Feito em ${curta(f.data)}` : `${ex.length} exercícios`;
      return `<button class="cartao letra" data-acao="${f ? 'abrir' : 'iniciar'}" data-v="${esc(f ? f.id : l)}"><b>${esc(l)}</b><span>${l === vez && !feito ? '<em>Treino da vez</em>' : ''}${sub}<small>${ex.slice(0, 3).map(i => esc(nomeEx(i.ex))).join(', ')}…</small></span><i>›</i></button>`;
    }).join('')}</section>`;
  },

  corpo() {
    const m = medida(), p = plano(), prox = R.proximaMedida(p, D.medidas, hoje);
    const r = R.resumoSemana(p, D, R.segundaDe(E.data), hoje);
    const mes = E.data.slice(0, 7), hist = [...D.medidas].sort((a, b) => b.data.localeCompare(a.data)).slice(0, 40);
    return cabecalhoData('Corpo') + `
    <section class="cartao"><h2>Peso</h2>${entrada('medidas', 'peso', m.peso, 'Peso', 'kg')}
      <p id="resumo-peso">${textoPeso(r)}</p></section>
    <section class="cartao"><h2>Medidas</h2><p>${!prox ? 'Todas as medidas programadas foram feitas.' : prox > hoje ? `Próxima: ${curta(prox)}` : `Medida de ${curta(prox)} disponível`}</p>
      ${entrada('medidas', 'cintura', m.cintura, 'Cintura', 'cm')}${entrada('medidas', 'quadril', m.quadril, 'Quadril', 'cm')}</section>
    <section class="cartao"><label class="linha"><span>Fotos do mês<small>${esc(quando(E.data, { month: 'long' }))}, guardadas na galeria</small></span><input type="checkbox" data-check="fotos" ${achar('meses', 'mes', mes)?.fotos ? 'checked' : ''}></label></section>
    <section class="cartao"><h2>Histórico</h2>${hist.length ? `<div class="rolagem"><table><thead><tr><th>Data</th><th>Peso</th><th>Cintura</th><th>Quadril</th></tr></thead><tbody>${hist.map(h =>
      `<tr><td><button class="texto" data-acao="data" data-v="${h.data}">${curta(h.data)}</button></td><td>${fmt(h.peso)}</td><td>${fmt(h.cintura)}</td><td>${fmt(h.quadril)}</td></tr>`).join('')}</tbody></table></div>` : '<p>Suas medidas aparecem aqui.</p>'}</section>`;
  },

  semana() {
    const p = plano(), m = p.metas, s = R.semanaDoPlano(p, E.semana), r = R.resumoSemana(p, D, E.semana, hoje);
    const ant = R.resumoSemana(p, D, R.addDias(E.semana, -7), hoje), sem = achar('semanas', 'segunda', E.semana);
    const limite = [R.segundaDe(hoje), R.segundaDe(p.periodo.fim)].sort()[1];
    const linha = (nome, v, alvo, texto) => `<div class="meta"><div><span>${nome}</span><b>${texto}${alvo > 0 && v >= alvo ? ' <i>✓</i>' : ''}</b></div><progress max="${alvo || 1}" value="${Math.min(v, alvo || 1)}" aria-label="${nome}"></progress></div>`;
    const dif = r.pesoMedio != null && ant.pesoMedio != null ? r.pesoMedio - ant.pesoMedio : null;
    return `<header class="topo"><button class="seta" data-acao="semana" data-v="-7" aria-label="Semana anterior">‹</button>
      <div><h1>${s.dentro ? `Semana ${s.n}` : 'Semana'}</h1><p>${curta(E.semana)} a ${curta(R.addDias(E.semana, 6))}${sem?.atipica ? ' · <mark>atípica</mark>' : ''}</p></div>
      <button class="seta" data-acao="semana" data-v="7" ${E.semana >= limite ? 'disabled' : ''} aria-label="Próxima semana">›</button></header>
    ${r.comecou ? `<section class="cartao"><h2>Metas</h2>
      ${linha('Treinos', r.treinos, m.treinosMin, `${r.treinos} · mín. ${m.treinosMin}, ideal ${m.treinosIdeal}`)}
      ${r.emAberto ? `<p>${r.emAberto} em aberto. Conclua para entrar na conta.</p>` : ''}
      ${linha('Dieta', r.dieta, m.dietaDias, `${r.dieta} de ${m.dietaDias} dias`)}
      ${r.livres ? `<p>Inclui ${r.livres} com refeição livre.</p>` : ''}
      ${linha('Caminhada', r.caminhada, r.metaCaminhada, `${r.caminhada} de ${r.metaCaminhada} min`)}
      ${linha(`Passos (${fmt(m.passos)})`, r.passos, r.diasPassos, r.diasPassos ? `${r.passos} de ${r.diasPassos} dias sem academia` : 'sem dias a contar')}
      ${linha(`Sono (${m.sono} h+)`, r.noites, r.noitesRegistradas, `${r.noites} de ${r.noitesRegistradas} · média ${fmt(r.sonoMedio)}`)}
      ${linha('Pesagens', r.pesagens, m.pesagens, `${r.pesagens} de ${m.pesagens}`)}</section>
    <section class="cartao numeros"><div><small>Peso médio</small><b>${fmt(r.pesoMedio)}</b><small>${dif == null ? 'kg' : `kg · ${dif > 0 ? '+' : dif < 0 ? '−' : ''}${fmt(Math.abs(dif))} na semana`}</small></div>
      <div><small>Cintura</small><b>${fmt(r.cintura)}</b><small>cm</small></div><div><small>Quadril</small><b>${fmt(r.quadril)}</b><small>cm</small></div></section>` : '<section class="cartao"><p>Esta semana ainda não começou. Você já pode marcá-la como atípica.</p></section>'}
    <section class="cartao" id="graficos">${graficos()}</section>
    <section class="cartao"><label class="linha"><span>Semana atípica<small>viagem, feriado, doença; nada é escondido</small></span><input type="checkbox" data-check="atipica" ${sem?.atipica ? 'checked' : ''}></label>
      <input class="nota" data-texto="semana" maxlength="500" aria-label="Nota da semana" placeholder="Nota da semana (opcional)" value="${esc(sem?.nota)}"></section>
    ${lembreteBackup()}`;
  },

  plano() {
    const p = plano(), sec = p ? E.secao : 'dados';
    const aba = (v, t) => `<button data-acao="secao" data-v="${v}" aria-pressed="${sec === v}">${t}</button>`;
    return `<header class="topo so"><div><h1>Plano</h1>${p ? `<p>${curta(p.periodo.inicio)} a ${curta(p.periodo.fim)}</p>` : ''}</div></header>
    ${p ? `<div class="opcoes tres secoes">${aba('dieta', 'Dieta')}${aba('ficha', 'Ficha')}${aba('dados', 'Dados')}</div>` : boasVindas()}
    ${{ dieta: verDieta, ficha: verFicha, dados: verDados }[sec](p)}`;
  },
};

const lista = v => Array.isArray(v) ? v : [];
const verDieta = p => p.dieta.refeicoes.map(r => `<section class="cartao"><h2 class="nome">${esc(r.nome)}</h2><ul class="refeicao">${r.itens.map((i, n) => {
  const d = r.detalhes?.[n];
  return `<li>${esc(i)}${d?.opcoes ? `<small><b>Opções:</b> ${esc(d.opcoes.join(', '))}</small>` : ''}${d?.trocas ? `<small><b>Troque por:</b> ${esc(d.trocas.join(', '))}</small>` : ''}</li>`;
}).join('')}</ul></section>`).join('') +
  (lista(p.dieta.observacoes).length ? `<section class="cartao"><h2>À parte</h2>${p.dieta.observacoes.map(o => `<p>${esc(o)}</p>`).join('')}</section>` : '');

function verFicha(p) {
  const letras = Object.keys(p.ficha);
  const l = letras.includes(E.letra) ? E.letra : R.proximoTreino(p, D.sessoes, hoje) ?? letras[0];
  const alvo = i => alvoTxt(i, UNID[p.exercicios[i.ex].medida]);
  return `<div class="opcoes letras">${letras.map(x => `<button data-acao="letra" data-v="${esc(x)}" aria-pressed="${x === l}" aria-label="Treino ${esc(x)}">${esc(x)}</button>`).join('')}</div>
  <section class="cartao"><h2 class="nome">Treino ${esc(l)}</h2><ul class="ficha">${p.ficha[l].map(i => {
    const x = p.exercicios[i.ex];
    const notas = [x.variacoes?.join(' ou '), x.unilateral && 'cada lado', x.obs, ...lista(i.alternativas).map(a => `ou ${nomeEx(a.ex)}, ${alvo(a)}`)].filter(Boolean);
    return `<li><span>${esc(x.nome)}${notas.map(n => `<small>${esc(n)}</small>`).join('')}</span><b>${alvo(i)}</b></li>`;
  }).join('')}</ul></section>`;
}

function verDados(p) {
  const ub = conf('ultimoBackup');
  return `<section class="cartao"><h2>Backup</h2><p>${ub ? `Último em ${curta(ub)}.` : 'Nenhum backup feito ainda.'} Tudo fica só neste aparelho.</p>
      <div class="opcoes dois"><button class="principal" data-acao="exportar" ${p ? '' : 'disabled'}>Exportar</button><button data-acao="importar">Importar</button></div></section>
    ${p ? '<section class="cartao"><h2>Plano</h2><p>Importe outro plano.json para mudar a ficha, a dieta ou as metas. Seus registros continuam.</p><button data-acao="importar">Trocar plano</button></section>' : ''}
    <section class="cartao"><h2>Armazenamento</h2><p>${persistente ? 'Protegido contra limpeza automática do navegador.' : 'O navegador ainda não garantiu a proteção dos dados. Instale o app na tela inicial e mantenha o backup em dia.'}</p></section>`;
}

// ---------- Gráficos ----------
function dadosGrafico() {
  const p = plano();
  if (E.graf === 'peso') return { un: 'kg', faixa: 2, titulo: 'Peso médio por semana', pontos: R.pontosPeso(p, D.medidas), detalhe: x => `${x.pesagens} ${x.pesagens === 1 ? 'pesagem' : 'pesagens'}`, vazio: 'A média aparece a partir da primeira pesagem do plano.' };
  if (E.graf === 'cintura') return { un: 'cm', faixa: 4, titulo: 'Cintura', pontos: R.pontosCintura(p, D.medidas), detalhe: x => `medida em ${curta(x.data)}`, vazio: 'A linha aparece a partir da primeira medida do plano.' };
  const ops = R.opcoesCarga(p, D.sessoes).map(o => ({ ...o, nome: nomeEx(o.exercicioId) + (o.variacao ? ` (${o.variacao})` : '') })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  if (!ops.some(o => o.chave === E.carga)) E.carga = ops[0]?.chave ?? null;
  return { un: 'kg', faixa: 10, titulo: 'Maior carga da semana', ops, pontos: R.pontosCarga(p, D.sessoes, E.carga), detalhe: x => `${fmt(x.reps)} reps, treino ${x.treino}`, vazio: 'As cargas aparecem a partir do primeiro treino do plano.' };
}
const leitura = (g, x) => `<b>${fmt(x.valor, 2)} ${g.un}</b> semana ${x.n} · ${esc(g.detalhe(x))}`;

function graficos() {
  const g = dadosGrafico(), aba = (v, t) => `<button data-acao="graf" data-v="${v}" aria-pressed="${E.graf === v}">${t}</button>`;
  const topo = `<h2>Evolução no plano</h2><div class="opcoes tres">${aba('peso', 'Peso')}${aba('cintura', 'Cintura')}${aba('cargas', 'Cargas')}</div>
    ${g.ops?.length ? `<select data-carga aria-label="Exercício">${g.ops.map(o => `<option value="${esc(o.chave)}" ${o.chave === E.carga ? 'selected' : ''}>${esc(o.nome)}</option>`).join('')}</select>` : ''}`;
  if (!g.pontos.length) return `${topo}<p>${g.vazio}</p>`;
  const sem = R.semanasDoPlano(plano()), e = R.escala(g.pontos.map(x => x.valor), g.faixa);
  const L = 34, W = 320, A = 24, B = 150, col = (W - L) / sem.length;
  const X = n => +(L + col * (n - .5)).toFixed(1), Y = v => +(B - (v - e.min) / (e.max - e.min) * (B - A)).toFixed(1);
  const ult = g.pontos.at(-1);
  return `${topo}<p class="leitura"><small>${g.titulo}</small><span aria-live="polite">${leitura(g, ult)}</span></p>
  <svg class="grafico" viewBox="0 0 ${W} 176" role="img" aria-label="${g.titulo}: ${g.pontos.map(x => `semana ${x.n}, ${fmt(x.valor, 2)} ${g.un}`).join('; ')}">
    ${sem.map((s, i) => achar('semanas', 'segunda', s)?.atipica ? `<rect class="atipica" x="${L + col * i}" y="8" width="${col}" height="${B - 8}"/>` : '').join('')}
    ${e.marcas.map(m => `<line class="grade" x1="${L}" x2="${W}" y1="${Y(m)}" y2="${Y(m)}"/><text x="${L - 6}" y="${Y(m) + 4}" text-anchor="end">${fmt(m)}</text>`).join('')}
    ${sem.map((_, i) => `<text x="${X(i + 1)}" y="169" text-anchor="middle">S${i + 1}</text>`).join('')}
    <line class="mira" x1="${X(ult.n)}" x2="${X(ult.n)}" y1="8" y2="${B}"/>
    <polyline points="${g.pontos.map(x => `${X(x.n)},${Y(x.valor)}`).join(' ')}"/>
    ${g.pontos.map(x => `<circle data-n="${x.n}" class="${x === ult ? 'atual' : ''}" cx="${X(x.n)}" cy="${Y(x.valor)}" r="${x === ult ? 6 : 4.5}"/>`).join('')}
    ${g.pontos.map(x => `<rect class="alvo" data-ponto="${x.n}" x="${X(x.n) - col / 2}" y="0" width="${col}" height="176"/>`).join('')}
  </svg>
  ${sem.some(s => achar('semanas', 'segunda', s)?.atipica) ? '<p class="legenda"><i></i>Semana atípica</p>' : ''}
  <details><summary>Ver em tabela</summary><table><thead><tr><th>Semana</th><th>${g.un}</th><th>Detalhe</th></tr></thead><tbody>${g.pontos.map(x => `<tr><td>${x.n}</td><td>${fmt(x.valor, 2)}</td><td>${esc(g.detalhe(x))}</td></tr>`).join('')}</tbody></table></details>`;
}
function marcarPonto(alvo) {
  const n = Number(alvo.dataset.ponto), g = dadosGrafico(), x = g.pontos.find(q => q.n === n);
  if (!x) return;
  const svg = alvo.closest('svg');
  svg.querySelectorAll('circle').forEach(c => { const a = Number(c.dataset.n) === n; c.classList.toggle('atual', a); c.setAttribute('r', a ? 6 : 4.5); });
  const cx = $(`circle[data-n="${n}"]`, svg).getAttribute('cx');
  $('.mira', svg).setAttribute('x1', cx); $('.mira', svg).setAttribute('x2', cx);
  $('.leitura span').innerHTML = leitura(g, x);
}
const redesenhar = () => { $('#graficos').innerHTML = graficos(); };

const boasVindas = () => `<section class="cartao"><h2>Para começar</h2>
  <ol><li><b>Instale primeiro.</b> No iPhone: Safari, Compartilhar, Adicionar à Tela de Início. No Android: menu do Chrome, Instalar app.</li>
  <li><b>Abra pelo ícone.</b> No iPhone, os dados do Safari e do app instalado são separados.</li>
  <li><b>Importe seu plano</b> (plano.json) ou um backup.</li></ol>
  <button class="principal largo" data-acao="importar">Importar arquivo</button></section>`;

const textoPeso = r => `${r.pesagens} de ${plano().metas.pesagens} pesagens na semana${r.pesoMedio != null ? ` · média ${fmt(r.pesoMedio)} kg` : ''}`;

// ---------- Sessão de treino ----------
const completo = i => i.series.every(s => s.valor != null);
const series = (it, un) => {
  const f = it.series.filter(s => s.valor != null);
  const cargas = [...new Set(f.map(s => s.carga))];
  if (cargas.length === 1) return `${cargas[0] == null ? '' : fmt(cargas[0], 2) + ' kg · '}${f.map(s => fmt(s.valor)).join(' / ')} ${un}`;
  return f.map(s => `${fmt(s.carga, 2)}×${fmt(s.valor)}`).join(' / ');
};
const infoEx = it => plano().exercicios[it.exercicioId] ?? { nome: it.exercicioId, medida: 'reps', carga: true };
const alvoTxt = (a, un) => `${a.series} × ${a.min === a.max ? a.max : `${a.min}-${a.max}`}${un === 'reps' ? '' : ' ' + un}`;
const sugestao = (s, i) => {
  const l = R.ultimaVez(D.sessoes, s, i.exercicioId, i.variacao ?? null);
  // sem histórico: usa o mínimo da faixa, para não inventar um topo batido
  return n => l?.mesmoTreino ? (l.item.series[n]?.valor ?? i.alvo.min) : i.alvo.min;
};

function dica(s, i) {
  const x = infoEx(i), l = R.ultimaVez(D.sessoes, s, i.exercicioId, i.variacao ?? null);
  if (x.progressao === false) return '';
  const mais = x.carga ? 'aumente a carga' : 'tente um pouco mais de tempo';
  if (R.bateuTopo(i)) return `Topo em todas as séries. Na próxima, ${mais}.`;
  if (i.series.every(r => r.valor == null) && l?.mesmoTreino && R.bateuTopo(l.item, i.alvo)) return `Você bateu o topo da última vez: ${mais} hoje.`;
  return '';
}

function telaSessao(s) {
  const feitos = s.exercicios.filter(completo).length;
  return `<header class="topo"><button class="seta" data-acao="fechar" aria-label="Voltar aos treinos">‹</button><div><h1>Treino ${esc(s.treino)}</h1><p id="contagem">${feitos} de ${s.exercicios.length} exercícios</p></div><span class="seta"></span></header>
  <label class="linha solta"><span>Data</span><input type="date" data-sessao-data value="${s.data}" max="${hoje}" required></label>
  ${s.exercicios.map((i, n) => {
    const x = infoEx(i), un = UNID[x.medida], aberto = n === E.aberto;
    const l = R.ultimaVez(D.sessoes, s, i.exercicioId, i.variacao ?? null), sug = sugestao(s, i), d = dica(s, i);
    const ops = R.opcoesDoSlot(plano(), s.treino, i.slot);
    return `<section class="cartao ex ${completo(i) ? 'ok' : ''}" data-ex="${n}">
      <button class="titulo" data-acao="expandir" data-v="${n}" aria-expanded="${aberto}"><span><strong>${esc(x.nome)}</strong><small>${alvoTxt(i.alvo, un)}${x.unilateral ? ' · cada lado' : ''}</small></span><i>${completo(i) ? '✓' : aberto ? '−' : '+'}</i></button>
      ${!aberto ? '' : `
      ${x.obs ? `<p>${esc(x.obs)}</p>` : ''}
      ${ops.length > 1 ? `<div class="opcoes dois">${ops.map(o => `<button data-acao="trocar" data-n="${n}" data-v="${esc(o.ex)}" aria-pressed="${o.ex === i.exercicioId}">${esc(nomeEx(o.ex))}</button>`).join('')}</div>` : ''}
      ${x.variacoes ? `<div class="opcoes dois">${x.variacoes.map(v => `<button data-acao="variar" data-n="${n}" data-v="${esc(v)}" aria-pressed="${v === i.variacao}">${esc(v)}</button>`).join('')}</div>` : ''}
      <p class="ultima">${l ? `${l.mesmoTreino ? 'Última vez' : `No treino ${esc(l.treino)}`} (${curta(l.data)}): <b>${series(l.item, un)}</b>` : 'Primeira vez neste exercício'}</p>
      <p class="dica" ${d ? '' : 'hidden'}>${d}</p>
      ${i.series.map((r, k) => `<div class="serie ${x.carga ? '' : 'sem-carga'}" data-serie="${k}"><b>${k + 1}</b>
        ${x.carga ? `<span class="medida"><input data-serie-campo="carga" inputmode="decimal" autocomplete="off" aria-label="Carga da série ${k + 1}" value="${campo(r.carga)}" placeholder="—"><i>kg</i></span>` : ''}
        <span class="medida"><input data-serie-campo="valor" inputmode="numeric" autocomplete="off" aria-label="${un} da série ${k + 1}" value="${campo(r.valor)}" placeholder="${sug(k)}"><i>${un}</i></span>
        <button class="check" data-acao="serie" data-n="${n}" data-v="${k}" aria-pressed="${r.valor != null}" aria-label="Confirmar série ${k + 1}">✓</button></div>`).join('')}
      <p class="ajuda">O ✓ confirma o número em cinza.</p>`}
    </section>`;
  }).join('')}
  ${s.status === 'concluida' ? '<p class="centro">Treino concluído. As alterações são salvas na hora.</p><button class="largo" data-acao="reabrir">Reabrir treino</button>' : '<button class="principal largo" data-acao="concluir">Concluir treino</button>'}
  <button class="texto largo" data-acao="excluir">Excluir este treino</button>`;
}

// Atualiza só os textos, sem recriar os campos (não perde foco nem toques).
function refrescarSessao(s, n) {
  const el = $(`[data-ex="${n}"]`), i = s.exercicios[n];
  el.classList.toggle('ok', completo(i));
  $('.titulo i', el).textContent = completo(i) ? '✓' : '−';
  i.series.forEach((r, k) => {
    const linha = $(`[data-serie="${k}"]`, el);
    $('.check', linha).setAttribute('aria-pressed', r.valor != null);
    for (const c of ['carga', 'valor']) {
      const inp = $(`[data-serie-campo="${c}"]`, linha);
      if (inp && inp !== document.activeElement) { inp.value = campo(r[c]); inp.removeAttribute('aria-invalid'); }
    }
  });
  const d = dica(s, i), p = $('.dica', el);
  p.hidden = !d; p.textContent = d;
  $('#contagem').textContent = `${s.exercicios.filter(completo).length} de ${s.exercicios.length} exercícios`;
}

// ---------- Render ----------
function render(topo = false) {
  const semPlano = !plano() && E.aba !== 'plano';
  $('main').innerHTML = semPlano ? `<header class="topo so"><div><h1>Rotina</h1><p>Seu acompanhamento diário</p></div></header>${boasVindas()}` : TELAS[E.aba]();
  document.querySelectorAll('.abas button').forEach(b => b.dataset.v === E.aba ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (topo) scrollTo(0, 0);
}
function abrirSessao(s) {
  E.sessao = s.id; E.aba = 'treino';
  E.aberto = s.exercicios.findIndex(i => !completo(i));
  render(true);
}

// ---------- Ações ----------
const ACOES = {
  aba(v) { E.aba = v; if (v === 'treino') E.sessao = null; if (v === 'semana') E.semana = R.segundaDe(E.data); render(true); },
  graf(v) { E.graf = v; redesenhar(); },
  secao(v) { E.secao = v; render(true); },
  letra(v) { E.letra = v; render(); },
  verDieta() { E.aba = 'plano'; E.secao = 'dieta'; render(true); },
  data(v) { if (v > hoje) return; E.data = v; render(); },
  semana(v) { E.semana = R.addDias(E.semana, Number(v)); render(); },
  dieta(v) { mudarDia({ dieta: dia().dieta === v ? null : v }); render(); },
  caminhada(v) { mudarDia({ caminhada: dia().caminhada === Number(v) ? null : Number(v) }); render(); },
  sono(v) {
    const a = dia().sono;
    mudarDia({ sono: a == null ? plano().metas.sono : Math.min(24, Math.max(0, a + Number(v))) }); render();
  },
  iniciar(v) {
    // treino aberto sem nenhuma série conta como não iniciado: reaproveita com a data de agora
    const vazia = R.sessoesDaSemana(D.sessoes, E.data).findLast(s => s.treino === v && s.status === 'andamento' && !R.emCurso(s));
    if (vazia) { if (vazia.data !== E.data) { vazia.data = E.data; salvarSessao(vazia); } return abrirSessao(vazia); }
    const agora = Date.now(), id = `${agora}-${Math.random().toString(36).slice(2, 8)}`;
    const s = R.criarSessao(plano(), D.sessoes, v, E.data, id, agora);
    salvarSessao(s); abrirSessao(s);
  },
  abrir(v) { abrirSessao(achar('sessoes', 'id', v)); },
  fechar() { E.sessao = null; render(true); },
  expandir(v) { E.aberto = E.aberto === Number(v) ? -1 : Number(v); render(); },
  serie(v, b) {
    const s = sessao(), n = Number(b.dataset.n), i = s.exercicios[n], r = i.series[v];
    r.valor = r.valor == null ? sugestao(s, i)(Number(v)) : null;
    salvarSessao(s); refrescarSessao(s, n);
  },
  trocar(v, b) {
    const s = sessao(), n = Number(b.dataset.n), i = s.exercicios[n];
    if (v === i.exercicioId || (i.series.some(r => r.valor != null) && !confirm('Trocar o exercício apaga as séries já registradas nele hoje. Trocar?'))) return;
    s.exercicios[n] = R.montarItem(D.sessoes, s, i.slot, R.opcoesDoSlot(plano(), s.treino, i.slot).find(o => o.ex === v), plano().exercicios[v].variacoes?.[0] ?? null);
    salvarSessao(s); render();
  },
  variar(v, b) {
    const s = sessao(), i = s.exercicios[Number(b.dataset.n)];
    if (v === i.variacao) return;
    i.variacao = v;
    if (i.series.every(r => r.valor == null)) i.series = R.montarItem(D.sessoes, s, i.slot, { ex: i.exercicioId, ...i.alvo }, v).series;
    salvarSessao(s); render();
  },
  concluir() {
    const s = sessao();
    if (!s.exercicios.some(i => i.series.some(r => r.valor != null)) && !confirm('Nenhuma série foi registrada. Concluir mesmo assim?')) return;
    s.status = 'concluida'; salvarSessao(s);
    E.sessao = null; E.aba = 'hoje'; E.data = s.data; render(true); avisar(`Treino ${s.treino} concluído.`);
  },
  reabrir() { const s = sessao(); s.status = 'andamento'; salvarSessao(s); render(); },
  excluir() {
    const s = sessao();
    if (!confirm(`Excluir o treino ${s.treino} de ${curta(s.data)}? As séries registradas serão apagadas.`)) return;
    salvar('sessoes', 'id', s, () => true); E.sessao = null; render(true);
  },
  exportar, importar: () => $('#arquivo').click(),
  atualizar() { navigator.serviceWorker.getRegistration().then(r => r?.waiting?.postMessage('ativar')); },
};

async function exportar() {
  const { dias, sessoes, medidas, semanas, meses } = D;
  const json = JSON.stringify({ tipo: 'rotina-backup', versao: 1, exportadoEm: new Date().toISOString(), dados: { dias, sessoes, medidas, semanas, meses, plano: plano() } });
  const arq = new File([json], `rotina-backup-${hoje}.json`, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [arq] })) await navigator.share({ files: [arq] });
    else throw new TypeError('sem compartilhamento');
  } catch (e) {
    if (e.name === 'AbortError') return;
    const url = URL.createObjectURL(arq);
    Object.assign(document.createElement('a'), { href: url, download: arq.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  salvarConf('ultimoBackup', hoje); render(); avisar('Backup exportado. Confira se o arquivo foi guardado.');
}

async function importar(arquivo) {
  let j;
  try { j = JSON.parse(await arquivo.text()); } catch { return avisar('Este arquivo não é um JSON válido. Nada foi alterado.'); }
  let novo;
  if (R.planoValido(j)) {
    if (plano() && !confirm('Trocar o plano atual por este? Seus registros continuam como estão.')) return;
    novo = { plano: [{ chave: 'atual', valor: j }] };
  } else if (R.backupValido(j)) {
    const { plano: p, ...r } = j.dados;
    const temDados = D.dias.length + D.sessoes.length + D.medidas.length > 0;
    const conta = x => `${x.dias.length} dias, ${x.sessoes.length} treinos e ${x.medidas.length} medidas`;
    if (temDados && !confirm(`O backup tem ${conta(r)}.\nEle substitui o que está no aparelho agora: ${conta(D)}.\n\nContinuar?`)) return;
    novo = { ...r, ...(p ? { plano: [{ chave: 'atual', valor: p }] } : {}) };
  } else return avisar('Arquivo não reconhecido como plano ou backup. Nada foi alterado.');
  try {
    escritas++;
    await fila; await db.substituir(novo); D = await db.carregarTudo();
  } catch (e) { console.error(e); return avisar('Falha ao importar. Seus dados anteriores foram mantidos.'); }
  E.sessao = null; E.aba = 'hoje'; pedirPersistencia(); render(true); avisar('Arquivo importado.');
}

// ---------- Eventos ----------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-acao]');
  if (b && !b.disabled) ACOES[b.dataset.acao](b.dataset.v, b);
});
for (const tipo of ['click', 'pointerover']) document.addEventListener(tipo, e => { const a = e.target.closest?.('[data-ponto]'); if (a) marcarPonto(a); });
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.num) {
    const [store, nome] = t.dataset.num.split('.'), r = R.lerNumero(t.value, CAMPOS[store][nome]);
    t.toggleAttribute('aria-invalid', !r.ok);
    if (!r.ok) return;
    (store === 'dias' ? mudarDia : mudarMedida)({ [nome]: r.valor });
    if (nome === 'caminhada') document.querySelectorAll('[data-acao="caminhada"]').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.v) === r.valor));
    if (nome === 'peso' && $('#resumo-peso')) $('#resumo-peso').textContent = textoPeso(R.resumoSemana(plano(), D, R.segundaDe(E.data), hoje));
  } else if (t.dataset.texto) {
    (t.dataset.texto === 'semana' ? mudarSemana : mudarDia)({ nota: t.value });
  } else if (t.dataset.serieCampo) {
    const s = sessao(), n = Number(t.closest('[data-ex]').dataset.ex), k = Number(t.closest('[data-serie]').dataset.serie), c = t.dataset.serieCampo;
    const r = R.lerNumero(t.value, c === 'carga' ? { max: 1000 } : { max: 3600, inteiro: true });
    t.toggleAttribute('aria-invalid', !r.ok);
    if (!r.ok) return;
    const linhas = s.exercicios[n].series;
    linhas[k][c] = r.valor;
    if (c === 'carga') linhas.slice(k + 1).forEach(x => { if (x.valor == null) x.carga = r.valor; }); // repete nas séries seguintes
    salvarSessao(s); refrescarSessao(s, n);
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'arquivo') { const f = t.files[0]; t.value = ''; if (f) importar(f); }
  else if ('carga' in t.dataset) { E.carga = t.value; redesenhar(); }
  else if (t.dataset.check === 'pesei') mudarDia({ pesei: t.checked });
  else if (t.dataset.check === 'fotos') salvar('meses', 'mes', { mes: E.data.slice(0, 7), fotos: t.checked }, vazio('mes'));
  else if (t.dataset.check === 'atipica') { mudarSemana({ atipica: t.checked }); render(); }
  else if ('sessaoData' in t.dataset) {
    const s = sessao();
    if (R.ehData(t.value) && t.value <= hoje) { s.data = t.value; salvarSessao(s); }
    render();
  } else if (t.getAttribute('aria-invalid') !== null) avisar('Valor fora do esperado: não foi salvo.');
});

// Ao voltar para o app: vira o dia e relê o banco (outra aba pode ter gravado).
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !D) return;
  const agora = R.hojeISO(), virou = agora !== hoje;
  if (virou) { if (E.data === hoje) E.data = agora; hoje = agora; E.semana = R.segundaDe(E.data); }
  await fila;
  const antes = escritas;
  try { const novo = await db.carregarTudo(); if (antes === escritas) D = novo; } catch (e) { console.error(e); }
  if (virou || !document.activeElement?.matches('input')) render();
});

async function pedirPersistencia() {
  try { persistente = await navigator.storage?.persisted() || await navigator.storage?.persist() || false; } catch { persistente = false; }
  if (E.aba === 'plano') render();
}

async function registrarSW() {
  if (!('serviceWorker' in navigator)) return;
  const tinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', async () => { if (tinha) { await fila; location.reload(); } });
  const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  const oferecer = () => { if (reg.waiting && navigator.serviceWorker.controller) avisar('Nova versão disponível.', { id: 'atualizar', texto: 'Atualizar' }); };
  oferecer();
  reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', oferecer));
}

try {
  D = await db.carregarTudo();
  render();
  if (plano()) pedirPersistencia();
} catch (e) {
  console.error(e);
  $('main').innerHTML = '<section class="cartao"><h1>Não foi possível abrir seus dados</h1><p>Feche outras abas do app e a navegação privada, depois abra de novo.</p></section>';
}
registrarSW().catch(console.error);
