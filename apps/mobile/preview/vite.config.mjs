import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, transformWithOxc } from 'vite';
import react from '@vitejs/plugin-react';

const here = path.dirname(fileURLToPath(import.meta.url));
const mobile = path.resolve(here, '..');
const stub = (f) => path.join(here, 'stubs', f);

/** Browser preview of the app for screenshots (see preview/README.md). Not shipped. */
export default defineConfig({
  root: here,
  plugins: [
    {
      // The app (and some React Native packages) write JSX in .js files.
      name: 'jsx-in-js',
      enforce: 'pre',
      async transform(code, id) {
        if (!/\.js$/.test(id.split('?')[0]) || !/<[A-Za-z>]/.test(code)) return null;
        // Metro's require('./x.png') becomes an imported URL.
        const imgs = [];
        const src = code.replace(
          /require\((['"])([^'"]+\.(?:png|jpe?g|webp))\1\)/g,
          (_m, _q, f) => {
            imgs.push(f);
            return `{ uri: __img${imgs.length - 1} }`;
          },
        );
        const head = imgs.map((f, i) => `import __img${i} from ${JSON.stringify(f)};\n`).join('');
        return transformWithOxc(head + src, id, { lang: 'jsx', jsx: { runtime: 'automatic' } });
      },
    },
    react(),
  ],
  define: { __DEV__: 'false', 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  resolve: {
    extensions: ['.web.js', '.js', '.jsx', '.json', '.mjs'],
    alias: [
      { find: /^react-native$/, replacement: 'react-native-web' },
      { find: 'react-native-keychain', replacement: stub('keychain.js') },
      { find: 'react-native-config', replacement: stub('config.js') },
      { find: '@react-native-community/netinfo', replacement: stub('netinfo.js') },
      { find: '@react-native-clipboard/clipboard', replacement: stub('clipboard.js') },
      { find: '@react-native-async-storage/async-storage', replacement: stub('storage.js') },
      { find: 'react-native-webview', replacement: stub('webview.js') },
      { find: '@notifee/react-native', replacement: stub('notifee.js') },
      { find: '@react-native-firebase/messaging', replacement: stub('messaging.js') },
      {
        find: '@nine/shared',
        replacement: path.resolve(mobile, '../../packages/shared/src/index.js'),
      },
    ],
    dedupe: ['react', 'react-dom', 'react-native-web'],
  },
  optimizeDeps: { rolldownOptions: { moduleTypes: { '.js': 'jsx' } } },
  server: { fs: { allow: [path.resolve(mobile, '../..')] } },
});
