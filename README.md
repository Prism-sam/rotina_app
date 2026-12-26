# Rotina

PWA para registrar treino, dieta, caminhada, sono e medidas. Sem backend: os dados ficam no IndexedDB do aparelho.

O plano (ficha, dieta, metas e datas) não faz parte deste repositório. Ele é importado de um `plano.json` na primeira abertura. O `.gitignore` bloqueia planos e backups.

- Rodar: `python3 -m http.server` nesta pasta
- Testar as regras: `node --test tests/*.test.mjs`
- Publicar: GitHub Pages, branch principal, pasta raiz
- A cada mudança, aumente `VERSAO` em `sw.js`; o app oferece a atualização
