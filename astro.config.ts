import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { sitemap } from './src/sitemap/sitemap.ts';

export default defineConfig({
  output: 'static',
  integrations: [sitemap()],
  // Printed checklists need absolute links; without SITE_URL they print no address at all.
  ...(process.env['SITE_URL'] ? { site: process.env['SITE_URL'] } : {}),
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        '@contracts': fileURLToPath(new URL('./src/contracts', import.meta.url)),
      },
    },
  },
});
