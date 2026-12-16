import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

// Share Vite's content-based asset names with the ordinary browser build.
export default defineConfig({
  plugins:[react()],
  // Markdown is a build-time dependency. Bundle its full tree for the production-only Node runtime.
  ssr:{noExternal:true,external:['react','react-dom','@phosphor-icons/react']},
  build:{
    ssr:'src/public-render.jsx',
    outDir:'dist/render',
    emptyOutDir:true,
    rollupOptions:{output:{entryFileNames:'public-render.mjs'}},
  },
});
