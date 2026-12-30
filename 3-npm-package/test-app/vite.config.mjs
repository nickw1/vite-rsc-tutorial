import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import rsc from '@vitejs/plugin-rsc';


export default defineConfig({
    plugins: [
        react(),
        rsc({
            entries: {
                rsc: './node_modules/vite-rsc-example/framework/entry.rsc.tsx',
                ssr: './node_modules/vite-rsc-example/framework/entry.ssr.tsx',
                client: './node_modules/vite-rsc-example/framework/entry.client.tsx'
            }
        })
    ],
    build: {
        minify: false,
    },
});