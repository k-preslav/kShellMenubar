import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      external: ['electron', /^koffi(\/.*)?$/, 'native-sound-mixer'],
      output: {
        format: 'cjs',
      },
    },
  },
  resolve: {
    // This ensures Vite doesn't try to process the internal bits of koffi
    browserField: false,
    mainFields: ['module', 'jsnext:main', 'jsnext'],
  },
});