import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const about = 'WaterRunner: jogo de corrida incremental em 3D no navegador. Uma corredora acelera sobre a água, desvia de pedras e animais, pula, desliza por baixo de troncos, voa em rampas, pega gotas e poderes, cumpre missões e compra melhorias. Três rios abertos: laguna de serra ao amanhecer, Rio Amazonas e cânion do Rio São Francisco. Também: runner 3D, endless runner, idle game.';

export default defineConfig(({ mode }) => ({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
  test: { include: ['tests/**/*.test.ts'] },
  // demo build: all rivers open and models and textures wrapped in JSON, for page hosts that refuse .glb and .ktx2
  plugins: mode !== 'demo' ? [] : [{
    name: 'demo',
    transformIndexHtml: (html: string) => html.replace('</title>', `</title><meta name="claude:search" content="${about}">`),
    closeBundle() {
      const dir = 'dist-demo/assets/';
      for (const f of readdirSync(dir)) if (f.startsWith('basis_transcoder')) rmSync(dir + f); // unused copy: the loader reads ./basis
        else if (/\.(glb|ktx2)$/.test(f)) { writeFileSync(`${dir}${f}.json`, JSON.stringify({ base64: readFileSync(dir + f).toString('base64') })); rmSync(dir + f); }
    },
  }],
}));
