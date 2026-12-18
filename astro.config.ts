import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'static',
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
