# WaterRunner: spec da vertical slice

Status: decisões tomadas para a slice 1 (caminhada → Mach 1). Tudo aqui pode ser vetado no PR.

## 1. Objetivo
Runner incremental 3D: de 5 km/h à velocidade da luz, cada marco com sensação própria.
**Slice 1:** um bioma (laguna rasa com arenito), caminhada → Mach 1, pipeline de render completo.
**Fora da slice:** Mach 5, órbita, luz, noite, outros biomas, trilha musical. Os marcos já existem nos dados, travados.

## 2. Conflito de arte resolvido: "PBR estilizado"
| Camada | Físico | Dirigido por arte |
|---|---|---|
| Luz | sol direcional, IBL (PMREM), Fresnel, absorção Beer-Lambert | paleta turquesa / arenito / rosa / ouro |
| Personagem | mesma luz, sombra e AO da cena | difusa em rampa (2 tons) + rim light |
| Céu | espalhamento Rayleigh + Mie numérico | nuvens pintadas, saturação elevada |
| Spray | iluminado pelo IBL e pelo sol | silhueta de "asas" |

## 3. Stack
three.js r188 `WebGPURenderer` + TSL (fallback WebGL2), TypeScript, Vite, Vitest. HUD em DOM. Sem framework de UI.

Assets são **gerados por código** (`npm run assets`): SDF → surface nets → glTF com Meshopt e LODs; texturas → KTX2/Basis.
Motivo: originalidade garantida, sem licença de terceiros. Única exceção: um HDRI CC0 (`@pmndrs/assets`).

## 4. Pipeline (ordem por quadro, HDR linear até o tone mapping)
1. **Atmosfera LUT** 256×128: Rayleigh + Mie; só quando o sol anda. Alimenta céu, névoa e reflexo da água.
2. **PMREM** da cena de ambiente (LUT + HDRI + rebatimento da água); só quando o sol anda > 3°.
3. **Sombras**: CSM (2 a 4 cascatas), texel snapping, PCSS em WebGPU e PCF largo em WebGL2.
4. **Pré-passe**: profundidade, normal, velocidade por objeto.
5. **GTAO** e **sombras de contato** (screen-space), meia resolução.
6. **Cena HDR**: opacos → água → spray e VFX. A água lê cor e profundidade já desenhadas (refração, absorção, SSR com fallback no céu, espuma de interseção).
7. **TAA** (jitter, reprojeção, clamp de histórico); SMAA no Low.
8. **Motion blur** por velocidade, com teto de comprimento.
9. **God rays** (High+), **bloom** mip-chain de baixa intensidade.
10. **Auto exposição → AgX → LUT 32³ → vinheta**; aberração, grão e linhas radiais só em alta velocidade.

| | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Escala de render | 0,75 | 0,85 | 1 | 1 |
| Cascatas × mapa | 2×1024 | 3×1024 | 3×2048 | 4×2048 |
| GTAO / contato | não | ½ | ½ | 1 |
| SSR (passos) | 0 | 10 | 18 | 28 |
| AA | SMAA | TAA | TAA | TAA |
| Motion blur (amostras) | 0 | 6 | 10 | 14 |
| God rays | não | não | sim | sim |
| Partículas | 3k | 8k | 16k | 28k |

Resolução dinâmica: escala 0,6 a 1,0 com histerese, alvo 60 fps.

## 5. Mundo e precisão
- **Origem flutuante contínua:** o corredor fica em z = 0 e o mundo passa por ele. A distância real é `double` na simulação e nunca chega à GPU; ruídos e ondas usam o deslocamento módulo o período do ladrilho.
- **Velocidade visual ≠ velocidade real.** 1:1 até 40 m/s, logarítmica depois (Mach 1 real ≈ 126 m/s visuais). Sem isso, a Mach 1 um obstáculo com 2 s de aviso estaria a 686 m e teria poucos pixels. HUD, moeda e marcos usam a velocidade real.
- Obstáculos são espaçados **em tempo**, não em metros, e sempre há uma faixa livre.
- **Efeito nunca esconde rival:** quando um rival corre à direita, a asa desse lado se dobra. O centro da tela fica livre de linhas de velocidade.
- Chunks procedurais determinísticos por semente, instancing, 3 LODs.

## 6. Economia
- **Gotas** = distância real × hidrodinâmica × combo × ecos.
- Velocidade máxima = `1,4 · 1,12^nível` m/s. Custo = `base · crescimento^nível`.

| Melhoria | Efeito por nível | Base | Cresc. |
|---|---|---|---|
| Passada | +12% de velocidade máxima | 3 | 1,26 |
| Explosão | +15% de aceleração | 25 | 1,35 |
| Hidrodinâmica | +20% de gotas | 40 | 1,6 |
| Ressonância | +10% no bônus de portais | 60 | 1,5 |

- **Portal:** impulso curto, combo (até ×2) e bônus de gotas. **Batida:** perde 45% da velocidade e o combo.
- **Eco Sônico (prestígio):** libera em Mach 1; zera gotas e melhorias, cada eco dá +25% de gotas para sempre.
- Meta: Mach 1 em 8 a 20 min na primeira corrida. O jogador-robô dos testes leva cerca de 10 min.

| Marco | Velocidade | Slice 1 | Sensação |
|---|---|---|---|
| Caminhada | 5 km/h | sim | ondulação, passos |
| Corrida | 20 km/h | sim | respingos nos pés |
| Guepardo | 110 km/h | sim | asas de spray, rival ao lado |
| Carro | 250 km/h | sim | linhas radiais, FOV |
| Caça | 900 km/h | sim | aberração, rival no ar |
| Mach 1 | 1.235 km/h | sim | cone de vapor, anel de choque, estrondo |
| Mach 5 | 6.174 km/h | não | plasma na proa |
| Órbita | 28.440 km/h | não | curvatura, céu negro |
| Luz | 1.079.252.849 km/h | não | aberração relativística, Doppler, o Sol para |

- **Sol:** a taxa do dia sobe com a velocidade e vai a zero na luz. Na slice o sol circula entre 10° e 52° de elevação e não se põe.

## 7. Verificação
- Vitest: economia, formatação, origem flutuante, justiça dos obstáculos.
- `npm run shots`: Chromium headless, WebGPU e WebGL2, capturas determinísticas e tempo de GPU por passe.
- **Limite conhecido:** o ambiente de desenvolvimento não tem GPU. Os tempos saem de um rasterizador por software: mostram a proporção entre passes, **não** provam 60 fps. Medir numa GPU intermediária é o critério de aceite pendente da slice.
- **HDRI pequeno:** 512×256. Serve para iluminação, não para reflexo nítido; o céu procedural faz esse papel.
