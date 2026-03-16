const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');

const fs = require('fs-extra');
const path = require('path');

module.exports = {
  packagerConfig: {
    asar: true,
    // asarUnpack ensures the .node binaries can be executed
    asarUnpack: [
      '**/node_modules/koffi/**',
      '**/node_modules/native-sound-mixer/**'
    ],
    // This tells Forge: "Even though Vite is bundling, don't ignore the koffi folder"
    ignore: (path) => {
      // If there is no path, it's the root, don't ignore
      if (!path) return false;
      // If it's the koffi folder, DO NOT ignore it
      if (path.includes('node_modules/koffi')) return false;
      // If it's any other node_module, ignore it (because Vite bundles them)
      if (path.includes('node_modules')) return true;
      // Otherwise, don't ignore
      return false;
    },
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-zip',
      platforms: ['win32'],
    },
  ],
  hooks: {
    packageAfterCopy: async (config, buildPath, electronVersion, platform, arch) => {
      const fs = require('fs-extra');
      const path = require('path');

      const modulesToCopy = ['koffi', 'native-sound-mixer'];

      for (const mod of modulesToCopy) {
        const src = path.join(__dirname, 'node_modules', mod);
        const dest = path.join(buildPath, 'node_modules', mod);

        if (await fs.pathExists(src)) {
          await fs.ensureDir(path.dirname(dest));
          await fs.copy(src, dest);
          console.log(`  --> Copied native module to build: ${mod}`);
        } else {
          console.warn(`  --> Warning: Could not find ${mod} in node_modules to copy!`);
        }
      }
    },
  },
  plugins: [
    {
      name: '@electron-forge/plugin-auto-unpack-natives',
      config: {},
    },
    {
      name: '@electron-forge/plugin-vite',
      config: {
        build: [
          {
            entry: 'src/main.js',
            config: 'vite.main.config.mjs',
            target: 'main',
          },
          {
            entry: 'src/preload.js',
            config: 'vite.preload.config.mjs',
            target: 'preload',
          },
        ],
        renderer: [
          {
            name: 'main_window',
            config: 'vite.renderer.config.mjs',
          },
        ],
      },
    },
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: false,
    }),
  ],
};
