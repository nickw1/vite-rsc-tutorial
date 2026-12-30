import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
    plugins: [
        react()
    ],
    build: {
        lib: {
            entry: resolve(import.meta.dirname, 'framework/main.ts'),
            name: 'vite-rsc-example',
            fileName: format => `vite-rsc-example.${format}.js`,
            formats: ["es"]
        },

        minify: false,
        rolldownOptions: {
            external: id => id.startsWith("node:") || id.startsWith("@vitejs/") || ['react', 'react-dom', 'vite', 'express'].indexOf(id) >= 0
        }
    },
});