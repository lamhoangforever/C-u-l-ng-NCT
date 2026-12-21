import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const PWA_ICON_192 = 'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAIAAADdvvtQAAAFCUlEQVR4nO3dS07jQBRG4aIV1giT3gdRj1tZSE/YI5MeWLIiB5yy/3rcx/mGrQBl3+OKoUN4uXy8FeCsX7MXAN8ICBICgoSAICEgSAgIEgKChIAgISBICAgSAoKEgCAhIEgICBICgoSAICEgSAgIEgKChIAgISBICAgSAoKEgCAhIEgICBICgoSAICEgSC6zF2DL1+3z6WNer+8DVuLFS/K3d6kpZl/ynpIGpHfzKGdJuQLq0c2jVCVlCWhMOveSZBQ/oPHp3AufUfBv4+fWY2EBvYXdgaxNLupWFDOg0/XUjLnrJ3fHWUBft8/9MZyYrjLX5l/u6QFa4yag+1H9dIoPjbPtnFp96fXzeMnIQUCPs/n25NaP8Olsdj5Vq/2v8hDsZ2T6u7Cv2+e3I3n8RyO3zPXzrlzwT2fADqMBHTpxdk7xoZVsHrzzsZYzMhpQ/bOM2TNbo+HT7ixGA6rkup7Fcgh+D8RuQMqtbqcPnMXs9lMsB+ROnqDvmQ7o9JX3en23dtUqx9J2JW2ZDugcg2d8WZLBhemsB3T0pFc+ftazRqfDmch6QF64vo9ROAio/ircPNLm5Xv6cGxyEFAls6f7cWFml3qCj4B6nHHjTzpeIvMRkHHGW+zKTUDnfjDt5TrecLRsNwE5vcrPvXTJ0cG6CajG0fPuaE5mhQpoiuTVRgvI46tCXfMRkNOr9rFdjy+z3OcjoEOU15XiqIABjUSsMQPajIrboH4cBOT0wt1Ue+IoXBy4g4DOiXe7alPYgAag0eI6oEP/O2b5Nsjy2p5yHJBl900E3n6K94Ba/e7YxBm73n6K94Amsp/mGA7eqX7/Gn29vu8PaX3LpqePHG89NL/7EDtQe2sN1nrtIUJATe6EeCPpcyIENJ7NIqcIElDlJmTnorezElGQgOxYykiy/ZRIAel3QsOmHmb7KZECGsZOiBaECqhmE5p+9U9fQFuhAqrRdXsw+LPK3qIFJF7fvccfbPsp8QKaK9v2U0IG1PUqVxKJt/2UkAGV4X+AJ7OYARkUcvspgQOKOjBrwgZkSuCaIwcUeGx2RA7IiNgdBw8o9vAsCB7QdOELjh9Q+BHOFT+giTK0myKgDIOcJUVAUySpNktAScY5XpaABsvTa6KA8gx1pEQBDZOq1FwBpRrtGLkCGiBbo+kCyjbg3tIF1FXCOjMGlHDM/WQMqJOcXSYNKOewe0gaUHNpi8wbUNqRt5U3oIYyt5g6oMyDb+Xl8vE2ew0N/Ptznb2EM37/vc1egir1DgQdAUFCQJAQECQEBAkBQUJAkBAQJAQECQFBQkCQEBAkBAQJAUFCQJAEeT0QZmEHgoSAICEgSAgIEgKChIAgISBICAiSy+wFtOH0D50G+NVYdiBICAgSAoIkSEAebyY8rvlRkIAwCwFBQkCQxAnI1y2Fr9XuiBMQpggVkJfL2ss6a4QKqHiYjf0VHhItIAwWMCDLl7jltZ0TMKBidU42VyWKGVCxNy1r62klbEDF0szsrKS5yAEVG5OzsIZ+ggdUZs8vdj0l1e/GD37Za/h0FvF3oNXIiSapp6TagVZdt6I86SwyBrRonlG2dBZ5A1qJJeXsZkVAW097Sl7MBgFBkui7MPRAQJAQECQEBAkBQUJAkBAQJAQECQFBQkCQEBAkBAQJAUFCQJAQECQEBAkBQUJAkBAQJAQECQFBQkCQEBAkBAQJAUFCQJAQECQEBAkBQfIf85F4Fki+15QAAAAASUVORK5CYII=';
const PWA_ICON_512 = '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';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        manifest: {
          name: 'Cầu Lông NCT — Quản lý giải nội bộ',
          short_name: 'Cầu Lông NCT',
          description: 'Quản lý giải cầu lông nội bộ Hội cầu lông Nguyễn Công Trứ',
          lang: 'vi',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          background_color: '#f6f8f7',
          theme_color: '#047857',
          icons: [
            {src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any'},
            {src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any'},
            {src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'},
          ],
        },
        workbox: {
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: ({url}) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
          ],
        },
      }),
      {
        name: 'write-pwa-icons',
        apply: 'build',
        closeBundle() {
          const distDir = path.resolve(__dirname, 'dist');
          fs.writeFileSync(path.join(distDir, 'pwa-192x192.png'), Buffer.from(PWA_ICON_192, 'base64'));
          fs.writeFileSync(path.join(distDir, 'pwa-512x512.png'), Buffer.from(PWA_ICON_512, 'base64'));
          fs.writeFileSync(path.join(distDir, 'pwa-maskable-512x512.png'), Buffer.from(PWA_ICON_512, 'base64'));
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: false,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
