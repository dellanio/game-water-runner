# Como chegar na luz e nas texturas do vídeo

Análise do vídeo de referência (lago ao amanhecer, 26 s, 2560×1440) e dos prompts que levam a esse resultado.

## 1. O que o prompt faz e o que ele não faz
Um prompt não cria esse nível sozinho. O vídeo depende de três coisas, nesta ordem:

1. **Luz e exposição.** Sol baixo, quase de frente, e imagem escura. É barato e responde pela maior parte do efeito.
2. **Reflexo da água.** O lago é um espelho escuro quebrado pelas ondas. Cor de água "bonita" atrapalha.
3. **Superfícies fotografadas.** Rocha, terra e casca vêm de fotogrametria. Ruído gerado por código não substitui.

"Fotorrealista, 8K, cinematográfico" não descreve nenhuma delas. Os prompts abaixo trocam adjetivo por medida.

## 2. Medidas
Luminância e saturação de 0 a 1, sobre quadros reduzidos a 320×180. Cor média da água em RGB de 0 a 255.

| | Vídeo | Jogo antes | Jogo agora |
|---|---|---|---|
| Sombras (p5) | 0,05 a 0,17 | 0,26 a 0,41 | 0,10 a 0,15 |
| Meio-tom (p50) | 0,11 a 0,48 | 0,58 a 0,64 | 0,34 a 0,43 |
| Altas luzes (p95) | 0,45 a 0,85 | não medido | 0,79 a 0,89 |
| Saturação média | 0,11 a 0,35 | 0,34 a 0,43 | 0,25 a 0,33 |
| Água | (93,77,67) a (103,101,101) | (120 a 144, 182 a 185, 184) | (94,97,84) a (127,123,105) |

O jogo estava bem mais claro, sem preto de verdade e com água turquesa.

O jogo agora: três cenas em High (laguna, Amazonas, cânion), sem HUD. O Amazonas ainda passa do vídeo em dois pontos, por causa da bruma contra o sol: altas luzes (0,89) e brilho da água (127,123,105).

## 3. O que produz cada traço

| Traço do vídeo | Causa | Onde está no jogo |
|---|---|---|
| Bordas acesas, silhuetas legíveis | sol a 5–31° de elevação, até 38° do eixo da câmera | `LOOKS` em `src/render/frame.ts` |
| Céu com volume | cumulus com autossombra e borda acesa | `src/render/clouds.ts`: raymarching num panorama, refeito em 64 faixas |
| Água escura e viva | espelho da cena + Fresnel; cada onda consulta o próprio raio refletido | `src/render/reflection.ts`, `src/render/water.ts` |
| Coluna de sol quebrada | variância das ondas cresce com a distância | `spread` em `water.ts` |
| Bruma com feixes | camada de 2 a 5 m, iluminada contra o sol e recortada pelas árvores | passe `Nevoa` em `src/render/pipeline.ts` |
| Rocha e terra críveis | albedo, normal e rugosidade escaneados; faixa molhada na linha d'água | `src/render/surface.ts`, `materials.ts` |
| Profundidade | três planos (margem, mata, serra) separados por névoa | `src/world/serra.ts`, `props.ts` |
| Contraste de filme | exposição pela média, AgX, preto firme, pouca cor | `pipeline.ts`, `src/render/lut.ts` |

Dois traços do vídeo ficaram de fora de propósito: **desfoque de fundo** e **bruma densa sobre o corredor**. Num runner os dois escondem obstáculo.

O visual escuro cobra um preço parecido: a sucuri sumia na água, com contraste de cerca de 1,1 contra 1 na luminância da tela. A correção foi um colar de espuma em volta do que está no corredor, que leva o contraste na linha de contato a 1,4–1,7.

## 4. Prompt de render (para um agente de código ou artista técnico)
```text
Refaça a imagem do jogo para parecer filmagem de um lago ao amanhecer. Mantenha a jogabilidade.

LUZ
- Sol baixo: 5° a 30° de elevação, de frente para a câmera, desvio máximo de 38° para os lados.
- Luz principal quente, preenchimento frio vindo do céu. Nenhuma luz ambiente constante.
- Folhas e capim com translucidez contra o sol. Nada de contorno desenhado.

EXPOSIÇÃO (confira em captura, sem HUD)
- Luminância: p5 entre 0,05 e 0,17; p50 entre 0,30 e 0,48; p95 até 0,85.
- Saturação média entre 0,15 e 0,35. Só o personagem pode passar disso.
- HDR linear até o fim, AgX, depois LUT com preto firme e realce quente.

ÁGUA
- Corpo escuro com absorção por distância (Beer-Lambert). Proibido turquesa uniforme.
- Reflexo planar da cena inteira. Cada pixel consulta o raio refletido pela normal da onda, não um deslocamento de UV.
- Três escalas de onda, com manchas lisas onde não há vento.
- Fresnel atenuado pela rugosidade, que cresce com a distância.
- Espuma só no rastro, num fio na margem e em volta dos obstáculos.

CÉU E AR
- Cumulus volumétricos cobrindo cerca de metade do céu, com borda acesa e base sombreada.
- Névoa de distância em dois níveis e bruma rasteira iluminada contra o sol.
- Serra no fundo, com pelo menos três planos de profundidade.

SUPERFÍCIES
- Rocha, terra, relva e casca de fotogrametria: albedo sem luz embutida, normal e rugosidade.
- Projeção triplanar, escala real em metros, mistura por altura e inclinação.
- Tudo que toca a água tem faixa molhada: albedo a 40%, rugosidade 0,13.

LIMITES
- Obstáculo e portal sempre legíveis: contraste mínimo de 1,4 contra 1 com a água em contato. Sem desfoque de fundo na corrida.
- 60 fps em 1080p numa GPU intermediária, quatro níveis de qualidade, tempo por passe.

ENTREGA
- Capturas das mesmas cenas antes e depois, com a tabela de luminância e saturação.
```

## 5. Prompts de textura
Em inglês, porque os modelos de imagem respondem melhor. Junte **base + material + negativo**.

**Base**
```text
Seamless tileable PBR albedo map, orthographic top-down photogrammetry scan, 2 m x 2 m area,
perfectly flat diffuse overcast light, no shadows, no highlights, no baked ambient occlusion,
neutral white balance, real-world colour values, uniform density with no focal point, 4K.
```
**Negativo**
```text
directional light, cast shadow, specular highlight, vignette, perspective, depth of field,
illustration, painted, stylised, oversaturated, text, watermark, visible seam, repeated motif.
```

| Material | Trecho do material |
|---|---|
| Arenito do cânion | `weathered red sandstone cliff, thin horizontal sediment layers, hairline cracks, dark desert varnish streaks, chipped edges, fine sand in crevices` |
| Rocha de rio | `grey-brown river granite boulder surface, pitted and rounded by water, faint mineral stains, sparse lichen dots` |
| Rocha com musgo | `damp rock 60 percent covered by short dense cushion moss, bare stone showing on ridges, tiny fern sprouts` |
| Solo de mata | `forest floor, dark moist soil, decomposing leaves, small twigs, fine roots, scattered seeds` |
| Barranco com relva | `short uneven riverbank grass over soil, dry blades mixed with green, small stones, bare patches` |
| Areia de rio | `coarse river sand, grain size 1 to 2 mm, faint wind ripples, a few flat pebbles` |
| Casca de araucária | `araucaria bark, horizontal peeling plates, grey-brown, resin marks, vertical fissures` |
| Folhas (atlas) | `isolated leaves of [species] on pure black background, both faces, flat scan, visible veins, slight insect damage, no overlap` |
| Escama de sucuri | `green anaconda skin, overlapping smooth scales, olive with black oval blotches, yellow flank spots, macro scan` |
| Pelagem de onça | `jaguar fur laid flat, short dense hair in one direction, broken rosettes with inner dots, macro scan` |

**Depois de gerar, sempre:**
1. Repita 3×3 e procure emenda ou motivo repetido.
2. Meça o albedo linear: rocha 0,10 a 0,35, solo úmido 0,03 a 0,10, folha 0,04 a 0,15. Acima disso a cena estoura.
3. Tire a luz residual dividindo pela versão muito desfocada (`surfaces()` em `tools/assets/scans.mjs` faz isso).
4. Gere normal e rugosidade a partir da altura, não da cor. Modelo de imagem costuma errar os dois.

Se existir escaneamento CC0 do material, prefira-o ao prompt: as seis superfícies do jogo vieram daí.

## 6. Prompt para gerar um clipe parecido em IA de vídeo
```text
Low camera one metre above a dark mountain lake at sunrise, moving forward. Sun 12 degrees above the
horizon, slightly right of frame, behind broken cumulus with glowing rims. Black-green water mirrors pine
forest and layered blue mountains, reflections stretched and broken by small wind ripples, narrow sun glitter
path. Thin mist drifting along cattail reeds and wet boulders. Exposure for the sky, deep natural shadows,
muted colours, 35 mm lens, fine film grain, real-time speed, no text.
```

## 7. O que ainda separa o jogo do vídeo
- **Animais** são esculpidos por código. Pelo, pena e escama de verdade pedem modelo escaneado ou gerado em ferramenta paga.
- **A personagem** usa malha humana e pele fotografada, mas o cabelo é feito de mechas planas e o tecido não simula dobras em movimento. Num close parado a imagem de referência ainda ganha.
- **Folhas** saem de um atlas vetorial. De longe convencem; a 2 m, não.
- **Margem próxima** na Laguna e no Amazonas tem menos detalhe que um escaneamento 3D de rocha e raiz. No São Francisco, paredão e pedras já são escaneados.
- **60 fps** não foi medido numa GPU real. O espelho desenha o cenário outra vez (15% do quadro na medição por software) e é o primeiro corte se faltar tempo.
