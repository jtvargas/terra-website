import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://jtvargas.github.io',
  base: '/terra-website',
  trailingSlash: 'always',
  output: 'static',
  integrations: [sitemap({ filter: page => !page.endsWith('/404.html') })],
});
