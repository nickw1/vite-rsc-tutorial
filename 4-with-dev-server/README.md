# Stage 4 - Adding a dev server

So it's all working in production, but obviously one of the advantages of using Vite for development is that it provides a dev server with Hot Module Reloading. So the next stage was to get it to work in dev mode.

Luckily Vite has an inbuilt API to create a dev server programmatically, which can then be injected into a Connect-compatible server such as Express as middleware.

This is easy to get started:

```typescript
import { createServer } from 'vite';
import type { Express } from 'express';
import { resolve } from 'node:path';

export async function createDevServer(app: Express) {

    const vite = await createServer({
        root: process.cwd(),
        server: { middlewareMode: true }
    });

    app.use(vite.middlewares);
}
```

For convenience, and to abstract away then somewhat messy approach of importing from `dist` in the server,
you can also create a function to import `handleRequest()` from the built RSC bundle from your app, and return it. Note how we use a dynamic import.

```typescript
export async function getRequestHandler() {
    const handleRequest = (await import(resolve(process.cwd(),'dist/rsc/index'))).default;
    return handleRequest;
}
```

Your server will then look something like this. Note how we either use `handleRequest()` or create the dev server,
depending on the value of `process.env.NODE_ENV`.

If using the dev server, it will handle the whole RSC processing for you, as in stage 1 before we even started 
creating an Express server.

```typescript
import express, { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { createRequest, sendResponse } from '@remix-run/node-fetch-server';

import { getRequestHandler, createDevServer } from 'vite-rsc-example';

const app = express();

app.get(/assets\/.*$/, express.static('dist/client'));

app.get('/api', (req, res) => {
    res.json({ api: true });
});


if (process.env.NODE_ENV == 'production') {
    const handleRequest = await getRequestHandler(app);
    app.use('/', async (req: ExpressRequest, res: ExpressResponse) => {
        const request = createRequest(req, res, { host: process.env.HOST });
        const response = await handleRequest(request);
        return sendResponse(res, response);
    });
} else {
    await createDevServer(app);
}

const PORT = 3000;
app.listen(PORT, () => {
    console.log(`App listening on port ${PORT}.`)
});
```

The consuming app is thus simple, with all complexity wrapped inside the framework package.

### Wrapping the Vite config into the packagew

So far, the consuming app has had to provide its own Vite config in dev mode, in order to specify the RSC entrypoints.
However this is not very developer-friendly: ideally we want people to be able to use our framework without worrying
about the details of Vite configuration.

So instead, we can wrap the Vite config into `createServer()` as follows:

```typescript
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

export async function createDevServer(app: Express) {
    const require = createRequire(resolve(process.cwd(), "package.json"));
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
```

Note also how we use `createRequire()` and `require.resolve()`, as we did for our build script.

### Externalisation

The use of Node APIs such as `resolve()` and `createRequire()` in code to be bundled will, however, cause a problem.
If you try to run this in dev mode, it will stop with a message which suggested it was unable to find what looked like browser-based polyfills for Node functions.

When you build the framework, you will get warnings such as that below.

```
[plugin rolldown:vite-resolve] Module "node:path" has been externalized for browser compatibility, imported by 
".../dist/shared/create-bundler-option-YGKfBl_D.mjs". 
See https://vite.dev/guide/troubleshooting.html#module-externalized-for-browser-compatibility for more details.
```
The [Vite docs referred to in the warning](https://vite.dev/guide/troubleshooting.html#module-externalized-for-browser-compatibility) gives this quote:

>This is because Vite does not automatically polyfill Node.js modules.
>We recommend avoiding Node.js modules for browser code to reduce the bundle size, although you can add polyfills manually. If the module is imported from a third-party library (that's meant to be used in the browser), it's advised to report the issue to the respective library.

Essentially, the bundler is trying to process `node:path` and potentially polyfill it for a browser environment (the framework bundler does not know that this code will be server-only). So the `node:path` (and other Node) imports are processed rather than kept intact, and replaced by polyfill stubs. This however will lead to errors at runtime in a
consuming server app, as these polyfill stubs will be included rather than the actual Node code.

What we really want instead is for the imports of Node packages to be left intact (unprocessed by the framework bundler) to be processed by the consuming app. Thankfully we can do this by means of Rolldown (Vite's bundler) *externalisation*. If a package is externalised, any imports referencing it will not be processed by the bundler, and
left intact in the output code. This will also mean that those packages will not be pulled in to the output bundle,
potentially drastically reducing its size.

We can specify an array of packages to externalise in the `rolldownOptions.external` option, but we can also
specify a *function* containing a boolean expression determining whether a package should be externalised or not.

We can use some logic in the framework's Vite config to do this:

```typescript
rolldownOptions: {
    external: id => id.startsWith("node:") || id.startsWith("@vitejs/") || ['react', 'react-dom', 'vite', 'express'].indexOf(id) >= 0
}
```

This will externalise anything beginning with `node:`, leaving the `node:` import intact and allowing server-based
applications to use the intended Node APIs. We also externalise other packages such as React, Vite and the Vite plugins to cut down on the size of the framework bundle. The intention is that consuming apps install these packages themselves.

### Conclusion

After completing the dev server stage, it now feels like we're getting towards a genuinely usable package. 
The last stage is to add support for Server Functions, and this will follow in Stage 5.

