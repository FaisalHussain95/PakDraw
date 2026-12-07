const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '..');

/**
 * npm workspaces hoist dependencies to the monorepo root, and
 * `@pakdraw/domain` is a symlink to `packages/domain`. Metro must watch the
 * whole monorepo and resolve from both node_modules folders.
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  watchFolders: [monorepoRoot],
  resolver: {
    nodeModulesPaths: [
      path.resolve(projectRoot, 'node_modules'),
      path.resolve(monorepoRoot, 'node_modules'),
    ],
    unstable_enableSymlinks: true,
    blockList: [/specimens-private\/.*/],
  },
};

module.exports = mergeConfig(getDefaultConfig(projectRoot), config);
