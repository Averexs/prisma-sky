// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://prisma-sky.com',
  integrations: [
    starlight({
      title: 'Prisma Sky',
      description: 'A free, self-hosted family calendar and dashboard that turns an old iPad into a Skylight-style wall display.',
      logo: { src: './src/assets/logo.svg', alt: 'Prisma Sky' },
      favicon: '/favicon.svg',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/Averexs/prisma-sky' }],
      editLink: { baseUrl: 'https://github.com/Averexs/prisma-sky/edit/main/website/' },
      customCss: ['./src/styles/custom.css'],
      components: { Footer: './src/components/Footer.astro' },
      lastUpdated: true,
      head: [
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
        { tag: 'meta', attrs: { property: 'og:image', content: 'https://prisma-sky.com/og-image.png' } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        { tag: 'meta', attrs: { name: 'theme-color', content: '#161c40' } },
      ],
      sidebar: [
        {
          label: 'Getting started',
          items: [
            { label: 'Install', slug: 'start/install' },
            { label: 'Install on Windows', slug: 'start/install-windows' },
            { label: 'Set up the iPad & iPhone', slug: 'start/devices' },
            { label: 'First steps', slug: 'start/first-steps' },
          ],
        },
        {
          label: 'Guides',
          items: [
            { label: 'Calendars', slug: 'guides/calendars' },
            { label: 'Chores & rewards', slug: 'guides/chores-rewards' },
            { label: 'Meals & recipes', slug: 'guides/meals-recipes' },
            { label: 'Lists, notes & countdowns', slug: 'guides/lists' },
            { label: 'Photos & sleep mode', slug: 'guides/photos' },
            { label: 'Smart home', slug: 'guides/smart-home' },
            { label: 'Customize the dashboard', slug: 'guides/customize' },
            { label: 'Raspberry Pi touchscreen', slug: 'guides/raspberry-pi' },
          ],
        },
        {
          label: 'Reference',
          items: [
            { label: 'Configuration', slug: 'reference/configuration' },
            { label: 'Updates & backups', slug: 'reference/updates-backups' },
            { label: 'Security', slug: 'reference/security' },
            { label: 'FAQ', slug: 'reference/faq' },
            { label: 'Changelog', slug: 'changelog' },
          ],
        },
      ],
    }),
  ],
});
