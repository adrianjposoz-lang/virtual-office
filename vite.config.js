import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';

// GitHub Pages can't send headers, so the production build carries the policy as a meta tag.
// connect-src must list every feed the page reads (src/main.js WORKER, for /status.json and /api/staff/*, and GITHUB_FEED).
const FEED_ORIGINS = ['https://virtual-office-status.adrianposoz.workers.dev', 'https://raw.githubusercontent.com'];

/** @returns {import('vite').Plugin} */
const contentSecurityPolicy = () => ({
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
      const policy = [
        "default-src 'none'",
        "script-src 'self'",
        `style-src ${styles.join(' ') || "'none'"}`,
        "img-src 'self' data:",
        `connect-src ${FEED_ORIGINS.join(' ')}`,
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; ');
      const anchor = '<meta charset="utf-8"/>';
      if (!html.includes(anchor)) throw new Error('index.html lost its charset meta; the CSP has nowhere to go');
      return html.replace(anchor, `${anchor}\n<meta http-equiv="Content-Security-Policy" content="${policy}"/>`);
    },
  },
});

export default defineConfig({ base: './', plugins: [contentSecurityPolicy()] });
