import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { createReadStream, readFileSync } from 'node:fs';
import pkg from './package.json' with { type: 'json' };

// GitHub Pages serves a project repo at https://<user>.github.io/<repo>/.
// Override with BASE_PATH=/ for a custom domain or user site.
const base = process.env.BASE_PATH ?? '/vlog-studio/';

// OCR (tesseract.js) runs fully in the browser. Its worker, WASM core and language data are
// shipped with the app under /ocr/ instead of being fetched from a third-party CDN.
const OCR_FILES = {
  'ocr/worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
  'ocr/tesseract-core-simd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'ocr/tesseract-core-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
  'ocr/lang/chi_sim.traineddata.gz': 'node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz',
  'ocr/lang/eng.traineddata.gz': 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
};
function ocrAssets(base) {
  return {
    name: 'ocr-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0]).replace(base, '');
        const src = OCR_FILES[path];
        if (!src) return next();
        res.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        createReadStream(src).pipe(res);
      });
    },
    generateBundle() {
      for (const [fileName, src] of Object.entries(OCR_FILES)) this.emitFile({ type: 'asset', fileName, source: readFileSync(src) });
    },
  };
}

/** Short commit id of this build (shown in the app so it is clear which version is running). */
function buildId() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

// When this build was made: shown next to the commit id, and written to version.json so a running
// app can ask the server which version is the newest (that file is never cached by the app).
const BUILD = { id: buildId(), built: new Date().toISOString(), version: pkg.version };
function versionFile() {
  return {
    name: 'version-file',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!(req.url ?? '').split('?')[0].endsWith('/version.json')) return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(BUILD));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(BUILD) });
    },
  };
}

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(`${pkg.version} · ${BUILD.id}`),
    __APP_BUILD__: JSON.stringify(BUILD),
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
  },
  plugins: [
    ocrAssets(base),
    versionFile(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      manifest: {
        id: base,
        name: 'Vlog Studio',
        short_name: 'Vlog Studio',
        description: '촬영 전 기획부터 현장 기록, 촬영 후 이야기 구성까지 관리하는 Vlog 제작 노트',
        lang: 'ko',
        dir: 'ltr',
        display: 'standalone',
        orientation: 'portrait',
        start_url: base,
        scope: base,
        background_color: '#f6f6f4',
        theme_color: '#f6f6f4',
        categories: ['productivity', 'lifestyle'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // OCR files (~9 MB) load only when the OCR screen is used; never precached.
        globIgnores: ['ocr/**'],
        navigateFallback: `${base}index.html`,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
