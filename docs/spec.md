# WaterRunner: spec da vertical slice

Status: decisões tomadas para a slice 1 (caminhada → Mach 1). Tudo aqui pode ser vetado no PR.

**Mudança de direção:** a arte saiu de "anime luminoso" para **fotografia de amanhecer**, a partir de um vídeo de referência. Medidas e prompts em [`visual-reference.md`](visual-reference.md).

## 1. Objetivo
Runner incremental 3D: de 5 km/h à velocidade da luz, cada marco com sensação própria.
**Slice 1:** três rios (Laguna na serra, Amazonas, São Francisco), caminhada → Mach 1, pipeline de render completo.
**Fora da slice:** Mach 5, órbita, luz, noite, trilha musical. Os marcos já existem nos dados, travados.

## 2. Divisão entre físico e dirigido
| Camada | Físico | Dirigido por arte |
|---|---|---|
| Luz | sol direcional, IBL (PMREM), Fresnel, absorção Beer-Lambert | sol sempre baixo e à frente, oscilando entre as margens |
| Personagem | mesma luz, sombra e AO da cena | uniforme é a cor mais saturada da cena, para leitura |
| Céu | Rayleigh + Mie numérico, cumulus com raymarching | cobertura por rio |
| Superfícies | seis escaneamentos com albedo, normal e rugosidade; paredão e pedras do cânion são fotogrametria | tom macro pintado no modelo; faixas de cor e verniz do deserto no paredão |
| Onda da corrida | relevo na malha da água, gotas em voo balístico, luz do IBL e do sol | altura limitada para nunca tapar um obstáculo a 30 m |

## 3. Stack
three.js r188 `WebGPURenderer` + TSL (fallback WebGL2), TypeScript, Vite, Vitest. HUD em DOM. Sem framework de UI.

Modelos são **gerados por código** (`npm run assets`): SDF → surface nets → glTF com Meshopt e LODs.
Superfícies são **fotografias CC0** da Poly Haven (arenito, rocha, rocha com musgo, solo, relva, casca), em dois arrays KTX2. Um array só mantém todo material abaixo do limite de 16 texturas do WebGPU.
A corredora é uma **malha humana CC0** (MakeHuman) no esqueleto do jogo: 44 mil triângulos em cinco malhas, dois arrays de textura 2048² com duas camadas (corpo; equipamento). O traje é costurado por código sobre a pose de repouso: painéis, vivos dourados, zíper, pontos, rugas nas juntas e grão, com relevo e rugosidade próprios. Pele com luz que atravessa, cabelo em mechas recortadas com brilho anisotrópico, cachecol de tricô com franja.
Paredões, pedras e tronco seco do sertão são **modelos escaneados CC0** (`tools/assets/photoscan.mjs`): malha reduzida a três LODs, cor com cavidades, normal e rugosidade próprias.
Espuma e respingo são **simulados e assados** (`tools/assets/splash.mjs`): um filme de 2×8 quadros com milhares de gotas em voo e um campo de espuma que rareia de manta para renda.

## 4. Pipeline (ordem por quadro, HDR linear até o tone mapping)
1. **Atmosfera LUT** 256×128: Rayleigh + Mie; só quando o sol anda. **Nuvens**: raymarching num panorama 2048×512, refeito uma faixa por quadro (64 faixas).
2. **PMREM** da cena de ambiente (céu com nuvens + rebatimento do chão); só quando o sol anda > 3°. **Reflexo**: a cena vista de baixo da água, com plano de corte oblíquo e mipmaps.
3. **Sombras**: CSM (2 a 4 cascatas), texel snapping, PCSS em WebGPU e PCF largo em WebGL2.
4. **Pré-passe**: profundidade, normal, velocidade por objeto.
5. **GTAO** e **sombras de contato** (screen-space), meia resolução.
6. **Cena HDR**: opacos → água → spray e VFX. A água lê cor e profundidade já desenhadas (refração, absorção) e consulta o espelho no raio refletido de cada onda, com o panorama do céu fora da tela.
7. **TAA** (jitter, reprojeção, clamp de histórico); SMAA no Low.
8. **Motion blur** por velocidade, com teto de comprimento.
9. **Bruma** em meia resolução (Medium+): raymarching de uma camada rasteira, recortada em feixes pelo que cobre o sol; mais fraca sobre a pista. **Bloom** mip-chain de baixa intensidade.
10. **Auto exposição → AgX → LUT 32³ → vinheta**; aberração, grão e linhas radiais só em alta velocidade.

| | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Escala de render | 0,75 | 0,85 | 1 | 1 |
| Cascatas × mapa | 2×1024 | 3×1024 | 3×2048 | 4×2048 |
| GTAO / contato | não | ½ | ½ | 1 |
| Espelho (escala) | 0,25 | 0,4 | 0,5 | 0,75 |
| AA | SMAA | TAA | TAA | TAA |
| Motion blur (amostras) | 0 | 6 | 10 | 14 |
| Bruma (passos) | não | 6 | 9 | 14 |
| Partículas | 3k | 8k | 16k | 28k |

Resolução dinâmica: escala 0,6 a 1,0 com histerese, alvo 60 fps.

## 5. Mundo e precisão
- **Origem flutuante contínua:** o corredor fica em z = 0 e o mundo passa por ele. A distância real é `double` na simulação e nunca chega à GPU; ruídos e ondas usam o deslocamento módulo o período do ladrilho.
- **Velocidade visual ≠ velocidade real.** 1:1 até 40 m/s, logarítmica depois (Mach 1 real ≈ 126 m/s visuais). Sem isso, a Mach 1 um obstáculo com 2 s de aviso estaria a 686 m e teria poucos pixels. HUD, moeda e marcos usam a velocidade real.
- Obstáculos são espaçados **em tempo**, não em metros, e sempre há uma passagem livre a no máximo dois obstáculos (6,8 m) da anterior.
- **Efeito nunca esconde rival:** quando um rival corre à direita, a asa desse lado se dobra. O centro da tela fica livre de linhas de velocidade.
- Chunks procedurais determinísticos por semente, instancing, 3 LODs.

### Fases
| Rio | Abre em | Cenário | Animais |
|---|---|---|---|
| Laguna | início | lago de serra: araucárias, pinheiros, taboas, cordilheira | capivara, garça, dourado; rival guepardo |
| Amazonas | 110 km/h | mata alagada, vitória-régia, tocos | sucuri e jacaré como obstáculo; onça como rival; boto, arara, tucano, capivara, bugio |
| São Francisco | 250 km/h | cânion, praias, caatinga, barca com carranca | carcará como rival; calango, bode, jumento, tatu, asa-branca |

O perfil de cada rio (largura, praia, profundidade, morros) é a mesma função na CPU e na GPU: `src/world/river.ts`.

### Surfe
Não há faixas para o jogador. A pista tem 14,8 m de margem a margem e o corredor para em qualquer ponto dela; só os obstáculos ocupam cinco posições fixas, a 3,4 m uma da outra.
- **Teclado:** segurar ← ou → abre a curva; soltar deixa deslizar até parar. **Dedo ou mouse:** ela segue o arrasto; um puxão para cima ou para baixo pula ou desliza sem soltar; um toque anda uma posição.
- A velocidade lateral vai de 4,6 m/s (andando) a 11,6 m/s. Entrada e velocidade são suavizadas em série, e a margem freia aos poucos: nunca há degrau nem parada seca (`surf()` em `src/sim/game.ts`, com teste).
- **Colisão** pela distância real até o obstáculo (`clearance()` em `src/sim/track.ts`). Dois obstáculos vizinhos fecham o vão entre eles.
- **Uma variável, `carve` (−1 a 1), move tudo junto:** o corpo inclina e agacha com os pés presos à água por cinemática inversa, a câmera rola 3°, a onda sobe do lado de fora e o som da borda aumenta.
- **Onda da curva:** parede com face de vidro atravessada pelo sol, crista que quebra e respingo que sai dela. O rastro segue a curva que ela fez: um cúbico pelos últimos 7 m (`Trail` em `src/render/wake.ts`).

### Desafios
| O que é | Como passar | Laguna | Amazonas | São Francisco |
|---|---|---|---|---|
| Obstáculo solto | contornar | rochas | tocos, jacaré | pedras, barca |
| Barreira baixa | pular | recife | sucuri | lajedo |
| Barreira alta | deslizar | pinheiro caído | tronco com cipós | pinguela com bandeirinhas |
| Travessia | ir para onde ele já passou | tora à deriva | jacaré nadando | barca |
| Rampa | entrar e voar | tablado sobre toras | tablado sobre toras | tablado sobre toras |
| Queda | sair de cima do alvo | – | – | pedra do paredão |
| **Desafio do rio** (6 linhas seguidas) | sem bater, vale bônus | Corredeira de toras | Túnel de cipós | Chuva de pedras |

- **Gotas douradas** desenham o caminho seguro: a curva que leva de uma passagem à outra, arco sobre o que se pula, rasante sob o que se desliza.
- **Poderes** (um a cada 9 linhas): ímã 10 s, gotas em dobro 12 s, escudo até a próxima batida.
- **Por um triz:** passar a menos de 75 cm do obstáculo, ou sair da frente dele no último 0,36 s, paga um extra.
- **Missões:** uma por vez, com progresso salvo. As metas crescem a cada volta da lista.
- Tudo é determinístico por semente (`src/sim/track.ts`) e entra aos poucos: uma novidade por vez, com a dica do comando até o jogador acertar a primeira.
- Bater nunca encerra a corrida: custa velocidade e combo.

## 6. Economia
- **Gotas** = distância real × hidrodinâmica × combo × ecos.
- Velocidade máxima = `1,4 · 1,12^nível` m/s. Custo = `base · crescimento^nível`.

| Melhoria | Efeito por nível | Base | Cresc. |
|---|---|---|---|
| Passada | +12% de velocidade máxima | 3 | 1,28 |
| Explosão | +15% de aceleração | 25 | 1,35 |
| Hidrodinâmica | +20% de gotas | 40 | 1,6 |
| Ressonância | +10% no bônus de portais | 60 | 1,5 |

- **Portal:** impulso curto, combo (até ×2) e bônus de gotas. **Batida:** perde 45% da velocidade e o combo.
- **Eco Sônico (prestígio):** libera em Mach 1; zera gotas e melhorias, cada eco dá +25% de gotas para sempre.
- Meta: Mach 1 em 8 a 20 min na primeira corrida. O jogador-robô dos testes leva cerca de 10 min. A Passada encareceu de 1,26 para 1,28 para compensar o que gotas douradas, missões e desafios rendem.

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

- **Sol:** a taxa do dia sobe com a velocidade e vai a zero na luz. Na slice ele fica entre 5° e 31° de elevação, sempre à frente, e não se põe.

## 7. Verificação
- Vitest: economia, formatação, origem flutuante, justiça dos obstáculos, desafios, poderes e missões.
- `npm run shots`: Chromium headless, WebGPU e WebGL2, capturas determinísticas e tempo de GPU por passe.
- **Limite conhecido:** o ambiente de desenvolvimento não tem GPU. Os tempos saem de um rasterizador por software: mostram a proporção entre passes, **não** provam 60 fps. Medir numa GPU intermediária é o critério de aceite pendente da slice.
- **Animais e folhas são gerados por código.** Convencem na distância de jogo, não em close.
