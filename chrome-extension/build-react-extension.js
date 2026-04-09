const path = require('path');
const esbuild = require('../Electron-WebApp/node_modules/esbuild');

const root = __dirname;
const nodeModules = path.join(root, '..', 'Electron-WebApp', 'node_modules');
const entries = [
  { in: path.join(root, 'src', 'popup.entry.jsx'), out: path.join(root, 'popup.js') },
  { in: path.join(root, 'src', 'admin.entry.jsx'), out: path.join(root, 'admin.js') },
  { in: path.join(root, 'src', 'user-auth.entry.jsx'), out: path.join(root, 'user-auth.js') },
  { in: path.join(root, 'src', 'proctor.entry.jsx'), out: path.join(root, 'proctor.js') }
];

async function build() {
  for (const entry of entries) {
    await esbuild.build({
      entryPoints: [entry.in],
      outfile: entry.out,
      bundle: true,
      format: 'esm',
      jsx: 'automatic',
      target: ['chrome120'],
      nodePaths: [nodeModules],
      loader: {
        '.js': 'jsx',
        '.jsx': 'jsx'
      },
      logLevel: 'silent'
    });
  }
}

build().catch((error) => {
  console.error(error);
  process.exit(1);
});
