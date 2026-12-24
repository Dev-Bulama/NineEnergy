const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const root = path.resolve(__dirname, '../..');
const shared = path.join(root, 'packages/shared');

/**
 * The app lives outside the npm workspaces (it needs React 19; the web app uses 18), so
 * Metro watches packages/shared directly and resolves every package — including the ones
 * shared imports, like zod — from this app's own node_modules.
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  watchFolders: [shared],
  resolver: {
    extraNodeModules: { '@nine/shared': shared },
    nodeModulesPaths: [path.join(__dirname, 'node_modules')],
    disableHierarchicalLookup: true,
    unstable_enablePackageExports: true,
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
