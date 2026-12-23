# WaterRunner

Runner incremental em 3D: de uma caminhada à velocidade da luz. Esta versão é a **slice 1**: três rios, da caminhada a Mach 1, com o pipeline de render completo. Decisões, economia e limites estão em [`docs/spec.md`](docs/spec.md); a análise da referência visual e os prompts, em [`docs/visual-reference.md`](docs/visual-reference.md).

![Laguna](docs/shots/cheetah.jpg)

## Rodar
```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # gera dist/
npm run build:demo # gera dist-demo/: três rios abertos e assets em JSON, para hospedagens que recusam .glb e .ktx2
npm test           # simulação e assets
```
Usa WebGPU e cai para WebGL2 sozinho.

| Controle | Ação |
|---|---|
| segurar ← → ou A D (toque ou mouse: arrastar para o lado) | surfar de uma margem à outra |
| espaço, ↑ ou W (toque: deslizar para cima) | pular a barreira baixa |
| ↓ ou S (toque: deslizar para baixo) | deslizar por baixo; no ar, cair logo |
| 1 a 4 | comprar melhoria |
| P | tempo de GPU por passe |

Parâmetros de URL: `?fase=laguna|amazonia|sao-francisco`, `?q=low|medium|high|ultra`, `?webgl` (força o fallback), `?manual` (modo de captura).

## Medir numa GPU de verdade
Abra o jogo, escolha a qualidade e aperte **P**: o painel mostra fps e milissegundos por passe (só em WebGPU, ou em WebGL2 com a extensão de timer).

## Estrutura
- `src/sim`: regras puras, sem render. Coberta por testes.
- `src/render`: atmosfera, água, sombras, spray, materiais e pós-processamento.
- `src/world`: streaming do cenário, personagem e rivais.
- `tools`: geração dos assets (`npm run assets`) e capturas (`npm run shots`, com o `dev` aberto).

## Créditos
Íris nasce do corpo paramétrico do **MakeHuman** (CC0), baixado do pacote npm `ara3d-data` e moldado, vestido e texturizado em `tools/assets/human.mjs` e `tools/assets/iris.mjs`; pele, olhos, fios de cabelo e o relevo do tênis partem de fotografias do mesmo pacote. O rosto é uma mistura de ajustes, não o de uma pessoa real. Animais, folhas, espuma, respingo e céu são gerados por código. Os paredões do cânion, as pedras do sertão e a tora são modelos escaneados **CC0** da Poly Haven: namaqualand_cliff_02, namaqualand_boulder_03, namaqualand_boulder_04 e dead_tree_trunk_02. Rocha, solo, relva e casca (`public/assets/superficie_*.ktx2`) são escaneamentos **CC0** da [Poly Haven](https://polyhaven.com): sandstone_cracks, rock_05, mossy_rock, forrest_ground_03, aerial_grass_rock e bark_brown_02, baixados do pacote npm `aframe-enviropacks`.
