# Stage 3 - Creating an installable package

Having integrated the Vite RSC plugin with Express successfully in a single application, the next stage is to create an installable NPM package which could be used with other applications.

The name I have used for the package is `vite-rsc-example`.

## The binary package script

Many NPM packages come with a default binary script, executable with the `npx` (NPM Execute) tool. To maximise developer
experience, we want users of the package be able to build and run it using its own script (e.g `npx vite-rsc-example`), rather than resort to directly using Vite.So the first stage was to develop a binary to orchestrate the build process. 

The first thing to do is to specify this in `package.json` with the `bin` option, e.g.:

```json 
"bin": "framework/app.js",
```

Let's now look at the executable script, `framework/app.js`. This needs to be plain JavaScript as `npm` cannot process TypeScript. As we are using Vite to build, the script needs to orchestrate Vite to build our package and thus needs to include the Vite config that we would otherwise use directly with Vite. Here is the script:


```javascript
#!/usr/bin/env node
import { resolve } from 'node:path';
import { createBuilder } from "vite";
import react from '@vitejs/plugin-react';
import rsc from '@vitejs/plugin-rsc';
import { createRequire } from 'node:module';

const require = createRequire(resolve(cwd, 'package.json'));
const ssrFile = require.resolve('vite-rsc-example/entry.ssr');
const rscFile = require.resolve('vite-rsc-example/entry.rsc');
const clientFile = require.resolve('vite-rsc-example/entry.client');

const cwd = process.cwd();

const builder = await createBuilder({
    root: cwd,

    plugins: [
        react(),
        rsc({
            entries: {
                rsc: rscFile, 
                ssr: ssrFile,
                client: clientFile
            }
        })
    ],
    build: {
        minify: false,
    }
});
await builder.buildApp();
```

Note how, in shell-script style we need to specify the executor with the "shebang" (`#!`) followed by the executable which processes the script.

The first thing we do is resolve the package exports for the RSC, SSR and clients entrypoints, to avoid having to specify absolute file paths for these. We do this using the `require.resolve()` API, which resolves a package export entrypoint into a full path. This is based on previous CommonJS standards (i.e. `require`) so the first thing we need to do is to create a require object using the `createRequire()` function, passing in the path of the library's `package.json`.

Next, we actually orchestrate the Vite build. To do this we need to take Vite's `createBuilder()` function. This takes the same options as a Vite config, so you can see for example an array of `plugins` (the React and RSC plugins), a `build` option (minification turned off now, which helps debugging) and also a `root` to specify the root of the build (the current working directory, as this will be executed in the consuming app's root directory).

This is quite straightforward - we can then perform `npx vite-rsc-example` to build our package. In fact, only the unbundled copies of the `framework` directory (containing the three entrypoints and the `app.js` above) actually need to be included in the package (via the `files` property of `package.json`) - no bundles needed. But originally I thought otherwise, building bundles from the RSC, SSR and client entrypoints and distributing these in the presumption that they could be imported by the consumer. This was where the fun began...

## Handling multiple environments

You might think that you could build bundles containing the RSC/SSR/client entrypoints from the framework source when 
building the framework, and in the consuming app, do something like this to import `handleRequest()` fromm the RSC entrypoint:

```typescript
import handleRequest from 'vite-rsc-example/rsc/dist/index.js';
```

However, this does not work. Why is this? Firstly, to add a bit of context, Vite/RSC-based applications contain *three entirely separate module graphs for each environment*, one for client, one for SSR, and one for RSC. The reason for these three module
graphs is because the rules for processing modules for the three environments are different; see for example [this Vite GitHub discussion](https://github.com/vitejs/vite/discussions/12715). From that discussion:


>When coupled with SSR, RSC requires three module graphs: Two on the server (RSC and SSR), one on the client. Sharing a single module graph between SSR and RSC is challenging because they require separate resolution and transformation rules: For RSC, resolution must respect the react-server export condition and client boundary modules ("use client") have to be transformed into client references.

When a Vite/RSC application is built, it creates *three separate bundles*, one for RSC, one for SSR and one for
client. These bundles contain processed versions (e.g. JSX converted to plain JavaScript) of our specific app
components, which can thus be run without problem by a non-Vite, non-JSX runtime such as Express or a browser.

This is, incidentally, why we need to use `import.meta.viteRsc.import()` statements to import code from a different environment, e.g. SSR code from the RSC entrypoint, or client code from the SSR entrypoint. These special imports, from my understanding, are basically directives for the Vite build process
to switch environment and ensure that the code produced goes in the correct final bundle (RSC, SSR, or client).

We cannot thus produce a bundle within the framework as this misses the whole point of the Vite building and
bundling process for an RSC application. Vite has to take *your app's* code and ensure
that *your* processed components are placed in the right bundle. A framework bundle containing the entrypoints will lack the `import.meta` processing instructions to switch environment correctly when your own app is built.

We thus need to provide the *unbundled* entrypoints in the NPM package, in addition to the package's built bundle. so that
they can be accessed from our app. This can be done via the `files` option in the framework's `package.json`:

```json
{
    "files": ["framework", "dist"]
}
```

So once we've done this, we have an NPM package containing unbundled `@vitejs/plugin-rsc` entrypoints.


Our `vite.config.mjs` within the consuming app needs to look like this:

```javascript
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
```
This is more or less the same as before, but the entrypoints are specified as being within the `vite-rsc-example` NPM package. On build, Vite processes the entrypoints and will output our own components to the correct bundle/bundles
(RSC, SSR or client). These bundles will be output in `dist/rsc`, `dist/ssr` and `dist/client`, respectively.

Each bundle is then ready to be processed by an ordinary, non-Vite environment such as a browser or Express.
So we can write our Express server as follows:

```typescript
import express, {  Request as ExpressRequest,  Response as ExpressResponse } from 'express';
import { createRequest, sendResponse } from '@remix-run/node-fetch-server';
import handleRequest from './dist/rsc/index'; 

const app = express();

app.get(/assets\/.*$/, express.static('dist/client'));

app.get('/api', (req, res) => {
    res.json({ api: true });
});

app.use('/', async(req: ExpressRequest, res: ExpressResponse) => {
   const request = createRequest(req, res, { host: process.env.HOST });
   const response = await handleRequest(request);
   return sendResponse(res, response);
});

const PORT = 3000;
app.listen(PORT, () => {
    console.log(`App listening on port ${PORT}.`)
});
```



## Filesystem router

We can now move on to filesystem routing. Luckily this is easier than it sounds, thanks to Vite's `import.meta.glob()` API. This processing instruction is extremely useful as it automagically creates a map of routes to components, making it very easy to create a router out-of-the-box. This is done, as you might expect, in the RSC entrypoint:

```typescript
const glob = import.meta.glob('/src/**/*.{js,jsx,ts,tsx}');
const componentRoutes: { [path: string]: ComponentType<AppProps> } = {};
for (const [path, loadModule] of Object.entries(glob)) {
    const cleanedPath = path.replace(/^\/src|(index)?\.(jsx|tsx|js|ts)$/g, "").toLowerCase();
    componentRoutes[cleanedPath] = ((await loadModule() as any).default) as ComponentType<AppProps>;
}
```

The above `import.meta.glob()` matches any file ending in `.js`, `.jsx`, `.ts` or `.tsx` within the `src` directory or any subdirectories of `src` and creates a map-like object with paths to those files (relative to the project root) as the keys, and *functions to load the corresponding components as modules* (not actual components) as the values. 
Being an `import.meta()` API, it's processed by Vite, not at runtime. Vite performs the globbing and outputs a map-like
object in the RSC bundle. Here is what the output code might look like, note how the glob has been expanded and we
end up with a map of each route found by the glob to imports of the module containing the relevant processed component:

```javascript
const glob = /* #__PURE__ */ Object.assign({
		"/src/Counter.tsx": () => import("./assets/Counter-DyYhnAoS.js"),
		"/src/index.tsx": () => import("./assets/src-Q2vdLHaz.js"),
		"/src/test1/index.tsx": () => import("./assets/test1-CUprHKsR.js")
	});
const componentRoutes = {};
for (const [path, loadModule] of Object.entries(glob)) {
	const replace = path.replace(/^\/src|(index)?\.(jsx|tsx|js|ts)$/g, "").toLowerCase();
	componentRoutes[replace] = (await loadModule()).default;
}
const path = new URL(request.url).pathname;
const App = componentRoutes[path] ?? componentRoutes[`${path}/`] ?? null;
```


In the `for` loop, we loop through each key/value pair and process the keys to produce clean paths. The `/src` is removed from the path, as is the final extension and any `index` that might be present in the path immediately before the final extension, so that `index.*` components are loaded by default from a given path. We add this cleaned-up path to a new map-like object, and set the corresponding value to be the actual component, by loading the dynamic module using the provided function.

Going back to the original, unprocessed, RSC entrypoint,
it's then easy to create a router from the `componentRoutes` map-like object:

```tsx
const path = new URL(request.url).pathname;

const App = componentRoutes[path] ?? componentRoutes[`${path}/`] ?? null;

// Convert RSC JSX to RSC payload
let rscStream = ReactServer.renderToReadableStream(
    App === null ? <h1>Cannot find component for path {path}</h1> : <App url={request.url} />
);
```

We obtain the path from the URL using the URL object's `pathname` and use it to index `componentRoutes`. If the path on its own fails, we try again with a trailing slash added, before giving up and setting our `App` component to `null`. Then, we create the RSC payload using either the resolved component, or a default JSX error message.

This all now works. Tested with a default `index.tsx` RSC directly in `src`; a client component (our `Counter`), and a component within a subdirectory of `src`.

## Proof-of-concept source

The POC framework is within `framework` in this directory. The consuming app is in `test-app` and, as can be seen from the `package.json`, uses the built NPM package containing the framework.

## What's next?

So a proof-of-concept framework which provides RSCs, a file-system based router, and Express integration has been produced which works in production mode (build and run). However, it's a little rough round the edges and needs cleaning up (importing from a local `dist` directory in the consuming app seems rather messy: we really want the package to orchestrate this); it doesn't support Server Functions (a key requirement); and also doesn't work in dev mode yet (another key requirement, albeit one easily solved). The next stage will implement a dev server.