// Camada do IndexedDB. O nome do banco é próprio porque *.github.io divide a origem entre projetos.
const CHAVES = { dias: 'data', sessoes: 'id', medidas: 'data', semanas: 'segunda', meses: 'mes', plano: 'chave', config: 'chave' };
export const STORES = Object.keys(CHAVES);
let conexao;

function abrir() {
  conexao ??= new Promise((ok, erro) => {
    const r = indexedDB.open('rotina-pwa', 1);
    r.onupgradeneeded = () => { for (const [n, k] of Object.entries(CHAVES)) r.result.createObjectStore(n, { keyPath: k }); };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => { db.close(); conexao = null; };
      db.onclose = () => { conexao = null; };
      ok(db);
    };
    r.onerror = () => { conexao = null; erro(r.error); };
  });
  return conexao;
}

async function transacao(stores, modo, fn, denovo = true) {
  const db = await abrir();
  let tx;
  try { tx = db.transaction(stores, modo); }
  catch (e) { // o iOS às vezes derruba a conexão em segundo plano
    conexao = null;
    if (denovo) return transacao(stores, modo, fn, false);
    throw e;
  }
  return new Promise((ok, erro) => {
    const saida = fn(tx);
    tx.commit?.(); // confirma já, sem esperar o navegador: protege se o app for fechado logo após o toque
    tx.oncomplete = () => ok(saida);
    tx.onabort = tx.onerror = () => erro(tx.error ?? new Error('Gravação interrompida'));
  });
}

export async function carregarTudo() {
  const reqs = await transacao(STORES, 'readonly', tx => STORES.map(s => tx.objectStore(s).getAll()));
  return Object.fromEntries(STORES.map((s, i) => [s, reqs[i].result]));
}
export const gravar = (store, valor) => transacao([store], 'readwrite', tx => { tx.objectStore(store).put(valor); });
export const apagar = (store, chave) => transacao([store], 'readwrite', tx => { tx.objectStore(store).delete(chave); });
// Tudo ou nada: se algo falhar, os dados anteriores permanecem.
export const substituir = dados => transacao(Object.keys(dados), 'readwrite', tx => {
  for (const [s, itens] of Object.entries(dados)) {
    const st = tx.objectStore(s);
    st.clear();
    itens.forEach(i => st.put(i));
  }
});
