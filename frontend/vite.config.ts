import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

// GitHub Pages has no SPA fallback: an unknown path gets 404.html with a 404
// status, so link previews of any route but the root came up empty. Serving the
// app shell from 404.html carries the preview tags to every route, and
// <tab>.html makes the tab roots (the URLs people actually copy) answer 200.
function githubPagesRoutes(): Plugin {
  let outDir = 'dist';
  return {
    name: 'github-pages-routes',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      const shell = resolve(outDir, 'index.html');
      for (const page of ['404', 'players', 'games', 'stats']) {
        copyFileSync(shell, resolve(outDir, `${page}.html`));
      }
    },
  };
}

export default defineConfig({
  base: process.env.NODE_ENV === 'production' ? '/magic-leaderboard/' : '/',
  define: {
    __DEV__: JSON.stringify(process.env.NODE_ENV === 'development'),
  },
  plugins: [react(), svgr(), githubPagesRoutes()],
  server: {
    port: 3000,
  },
});
