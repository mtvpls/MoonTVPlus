import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function webosClassicHtmlPlugin() {
  return {
    name: 'webos-classic-html',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html) {
      return html
        .replace(/<script\s+type="module"(?:\s+crossorigin)?\s+src="([^"]+)"><\/script>/g, '<script defer src="$1"></script>')
        .replace(/<link\s+rel="stylesheet"\s+crossorigin\s+href="([^"]+)">/g, '<link rel="stylesheet" href="$1">');
    },
  };
}

export default defineConfig(({ command }) => {
  const devProxyTarget = command === 'serve'
    ? (process.env.WEBOS_DEV_SERVER_URL || 'http://127.0.0.1:3000')
    : '';

  return {
    base: './',
    define: {
      __WEBOS_DEV_PROXY_TARGET__: JSON.stringify(devProxyTarget),
    },
    plugins: [react(), webosClassicHtmlPlugin()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'chrome79',
      modulePreload: false,
      rollupOptions: {
        output: {
          format: 'iife',
          inlineDynamicImports: true,
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 4173,
      strictPort: true,
      allowedHosts: ['terminal.local'],
      proxy: {
        '/__moontvplus_proxy': {
          target: process.env.WEBOS_DEV_SERVER_URL || 'http://127.0.0.1:3000',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/__moontvplus_proxy/, ''),
        },
      },
    },
  };
});
