
import { createServer } from 'vite';
import type { Express } from 'express';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import rsc from '@vitejs/plugin-rsc';
import { createRequire } from 'node:module';



export async function createDevServer(app: Express) {
    const require = createRequire(resolve(process.cwd(), "package.json"));;
    const vite = await createServer({
        root: process.cwd(),
        server: { middlewareMode: true },
        configFile: false,
        plugins: [,
            react(),
            rsc({
                entries: {
                    rsc: require.resolve('vite-rsc-example/entry.rsc'),
                    ssr: require.resolve('vite-rsc-example/entry.ssr'),
                    client: require.resolve('vite-rsc-example/entry.client')
                }
            })
        ],
    });

    app.use(vite.middlewares);
}


export async function getRequestHandler() {
    const handleRequest = (await import(resolve(process.cwd(), 'dist/rsc/index'))).default;
    return handleRequest;
}
