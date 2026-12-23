# WaterRunner

Runner incremental em 3D: de uma caminhada à velocidade da luz. Esta versão é a **slice 1**: um bioma, da caminhada a Mach 1, com o pipeline de render completo. Decisões, economia e limites estão em [`docs/spec.md`](docs/spec.md).

![Mach 1](docs/shots/mach1.png)

## Rodar
```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # gera dist/
npm test           # simulação e assets
```
Usa WebGPU e cai para WebGL2 sozinho.

| Controle | Ação |
|---|---|
| ← → ou A D (toque: lados da tela) | trocar de faixa |
| espaço, ↑ ou W (toque: deslizar para cima) | pular o recife baixo |
| 1 a 4 | comprar melhoria |
| P | tempo de GPU por passe |

Parâmetros de URL: `?q=low|medium|high|ultra`, `?webgl` (força o fallback), `?manual` (modo de captura).

## Medir numa GPU de verdade
Abra o jogo, escolha a qualidade e aperte **P**: o painel mostra fps e milissegundos por passe (só em WebGPU, ou em WebGL2 com a extensão de timer).

## Estrutura
- `src/sim`: regras puras, sem render. Coberta por testes.
- `src/render`: atmosfera, água, sombras, spray, materiais e pós-processamento.
- `src/world`: streaming do cenário, personagem e rivais.
- `tools`: geração dos assets (`npm run assets`) e capturas (`npm run shots`, com o `dev` aberto).

Modelos e texturas são gerados por código. Única exceção: `sky.exr`, HDRI CC0 do pacote `@pmndrs/assets`.
