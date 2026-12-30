# Stage 5 - Adding server functions

This stage introduces *server functions* (also known as *server actions*) - functions which reside server-side and are called in a seamless, RPC-like manner from client components without having to make API calls. Server functions work using the RSC payload format: the call is encoded in RSC payload, interpreted by the RSC entrypoint, and an RSC payload response is sent back which is then intercepted by code in the client entrypoint.

## Server Functions

There is a reference implementation for server functions in the [GitHub repo for the plugin](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-rsc/examples/basic). That said the reference implementation is not a simplest-possible-case; it's useful, therefore, to examine a bare minimum for a basic implementation. The reference implementation for example includes handling of HTML-only forms connected to Server Functions for progressive enhancement, a nice-to-have feature, but not required for an absolute basic example.

### Server-side

We need to modify the RSC entrypoint to handle the possiblilty of the request being for a server function, rather than
a standard RSC:

```typescript
import * as ReactServer from '@vitejs/plugin-rsc/rsc';

import type { ComponentType, ReactElement } from 'react';
import type { AppProps, RscPayload, ReturnValue } from './types';


export default async function handleRequest(request: Request): Promise<Response> {

    let rscStream: ReadableStream | null = null;
    const url = new URL(request.url);

    let isServerFunction = false;

    if (request.method == 'POST' && url.pathname.endsWith("_.rsc")) {
        console.log("rsc: Got a server function");

        const { status, returnValue } = await handleServerFunction(request);

        // Convert RSC JSX to RSC payload
        rscStream = ReactServer.renderToReadableStream<ReturnValue>(
            returnValue
        );
        isServerFunction = true;
        return new Response(rscStream, {
            status,
            headers: {
                'content-type': 'text/x-component;charset=utf-8'
            }
        });
    } else {
        // Handle a component request, as before...
    }
}

// This code is based on the example from the @vitejs/rsc-plugin repo
// https://github.com/vitejs/vite-plugin-react/blob/304a92a9e6fb0374bf7e0bca363984c5d5c73590/packages/plugin-rsc/examples/basic/src/framework/entry.rsc.tsx
async function handleServerFunction(request: Request) {

    // from the example
    let returnValue: ReturnValue = { ok: true, data: undefined };
    const actionId = request.headers.get("x-rsc-action") ?? null;
    let status = 200;

    // It appears each action has a unique ID
    if (actionId !== null) {
        const contentType = request.headers.get('content-type');
        // If a form was sent, get the form data, otherwise just get plain text from the request body
        const body = contentType?.startsWith('multipart/form-data')
            ? await request.formData() : await request.text();
        // Decode the contents of the body
        const args = await ReactServer.decodeReply(body);
        // Obtain the actual server action function from its actionId
        const action = await ReactServer.loadServerAction(actionId);
        try {
            // This calls the specified server action
            const data = await action.apply(null, args);
            // ... and return whatever it returns to the client
            returnValue = { ok: true, data };
        } catch (e) {
            returnValue = { ok: false, data: e };
            status = 500;
        }


    } else {
        returnValue = { ok: false, data: 'Missing actionId' };
        status = 400;
    }

    return { status, returnValue };
}
```
We first need to check the request method. Because Server Functions are normally used to create or update data, the first thing we do is check whether the request method was `POST`. We also check whether the URL path ended with `_.rsc` which is a special marker to inform the server that this is a Server Function request; this will be added on the client side, which we will come to later. If it is, we then call the `handleServerFunction()` function to process the request.

This function checks the content type of the request; we read data from the request according to whether a form was sent (`Content-Type` is `multipart/form-data`) or not. A form would typically be used if you are making use of `useActionState()` on the client plus a `form` with an `action`; otherwise the data is read directly from the request body, which will be the case if you call the Server Function directly.

We then obtain the function arguments calling the Vite RSC plugin's `decodeReply()` function, which decodes the RSC payload format. It's slightly confusing that the word "reply" is used here, as you might think a reply is what the Server Function sends back: here, it actually means the request payload from the client.

We then load the specific Server Action (Server Function) using the `actionId` which is a unique ID sent from the client via the custom `x-rsc-action` header, and is normally made up of the module containing the Server Function plus a hash and the name of the export we are using. This is again supplied on the client side - more later. Having obtained the correct Server Function we then send the decoded data to it and receive the return value.

Finally the data, plus a success/error flag, is sent back from the function.

Back in the main RSC `handleRequest()` method, we receive the return value and render it to an RSC stream using `renderToReadableStream()`, sending it back to the client with a content type of `text/x-component`, which the client can recognise and act on appropriately.

So that is essentially all that is required to implement Server Functions server-side! However, we also need to handle them on the client too. The consumer code will call the Server Function either as a normal function call as a form action, and something on the client needs to turn this into a request which the server can understand. This code goes inside the RSC client component.

### Client-side

So now to the code which is needed to handle server functions on the client side. Again, this is taken from the
example in the Vite RSC plugin repo.

```typescript
// Based on the @vitejs/plugin-rsc example at:
// https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-rsc/examples/basic/src/framework/entry.browser.tsx

ReactClient.setServerCallback(async (id, args) => {
    console.log(`client: Detected server action request: ID is ${id}`);
    const url = new URL(window.location.href);
    url.pathname += "_.rsc";
    const action = {
        id,
        body: await ReactClient.encodeReply(args)
    };
    const headers = new Headers();
    headers.set('x-rsc-action', action.id);
    const renderRequest = new Request(url.toString(), {
        headers,
        method: 'POST',
        body: action.body
    });
    console.log("Headers of created request:");
    console.log(renderRequest.headers);
    const payload = await ReactClient.createFromFetch<ReturnValue>(fetch(renderRequest));
    const { ok, data } = payload;
    if (!ok) throw data;
    return data;
});
```

We use the `setServerCallback()` function of the Vite RSC plugin to specify a callback function which will run whenever the client entrypoint requests to run a Server Function (from my understanding, this is integrated with consumer client code by the React bootstrap we inject at initial render). This takes two parameters: `id`, the action ID (which we discussed above), and `args` (the arguments to the Server Function).

You can see that this adds the `_.rsc` marker, which the server later uses to recognise that this is an RSC request, as described above. We also create a `POST` request and add the custom `x-rsc-action` header containing the action ID, also described above. We then call `fetch()`, passing in the render request to it, which returns a `fetch` promise and this promise is passed to the `createFromFetch()` RSC plugin function (we use this rather than a plain `fetch` due to the different environments). This will resolve with the payload returned from the server entrypoint, or more specifically an object containing the payload and a success status flag. If it failed we throw the data (which will contain an error message) otherwise we return it; this data will then be received by the consumer component calling the server function, either as a simple return value or as action state, as appropriate.

Thanks to the examples, implementing basic Server Functions is quite painless.

## Implementing a refresh function

Having implemented Server Functions, it became apparent that a further fairly essential piece of functionality would be to implement refresh of the component tree without full page reload. So for example, if you add a new record to a database using a Server Function, and on the same page is a list of database results, you really want to refresh that list as soon as a new item is added, in other words when the Server Function returns, so that the list reflects the
new record.

But how *do* you refresh? You essentially have to tell the RSC server to send RSC payload *directly back to the client*, bypassing SSR. The client can then receive the payload and update the component tree.

### Client side

On the client entrypoint, as we have seen, hydration is performed by the `hydrateRoot()` function. This has a return
value of type `Root` which we haven't needed previously. Now, however, we will need it as we apply our new RSC
payload directly to this root, in order to refresh the tree. So we store it in a variable: 

```tsx
import { setRoot } from './client';

const root = hydrateRoot(
    document,
    <ClientRoot />
);

setRoot(root);
```

We then need to implement the `refresh()` API somewhere. It's not entrypoint code, but part of the public API of
our package, so it makes sense to place it in a separate exported module for the client, let's say `client.ts`.

`client.ts` was a separate standalone module which would contain the `refresh()` function, allowing consumers to import `refresh()` without having to import the set of RSC entrypoints, which leads to issues. The refresh handling in `client.ts` was as follows. Note how it needs access to the `root`, which is supplied from the client entrypoint, hence the
`setRoot()` function.

We then fetch our component tree as an RSC payload from the server (more on this below) and pass it to the root's `render()` method. Note how we pass in a custom header to the RSC server again: `x-no-ssr`. This tells the server to send the payload back to the client, bypassing SSR.

Here is a first attempt at a `refresh()` function.

```typescript
let root: Root | null;

export function setRoot(rootIn: Root) {
    root = rootIn;
}

export async function refresh() {
    try {
        if (root !== null) {
            const tree = await ReactClient.createFromFetch<ReactNode>(fetch(window.location.href, {
                headers: {
                    'Cache-Control': 'no-cache',
                    'x-no-ssr': '1'
                }
            }));
            root.render(tree);
        } else {
            console.error("cannot render tree - root is null");
        }
    } catch (e) {
        console.error('refresh(): Error', e);
    }
}
```

We then also import `client.ts` from our consumer component (assuming it's exported from the package as `/client`),
so we can call `refresh()`:

```tsx
"use client"

import { refresh } from 'vite-rsc-example/client';

export default ClientComponent {
    // ...
}
```

This however has a problem. Remember that even client components are rendered server-side with SSR. Thus, *if a client
component has any browser-only APIs in module scope, it will cause an error when SSR is done, as the server will
not be able to access the browser APIs*. Here, the `client.ts` module is using client-only APIs, in particular
`ReactClient`. If `ReactClient` imports includse browser-only APIs in module scope, these will be run by any `import` statements in the SSR environment, and as this is a server environment this will clearly not work.

The exact same occurs if you try to import the client entrypoint directly into your own components. Because the
components are rendered server-side initially with SSR, any browser APIs at module scope within the client entrypoint (quite apart from `ReactClient` imports made from the entrypoint) will cause the SSR to crash as they are not available.

How can we resolve this? The `refresh()` logic needs to be moved into the client entrypoint, so that it will not be
touched by SSR. We can then pass it into the `client.ts` module by way of a callback. First the relevant client entrypoint code:

```typescript
export async function refreshCallback() {

    try {
        if (root !== null) {
            const tree = await ReactClient.createFromFetch<ReactNode>(fetch(window.location.href, {
                headers: {
                    'Cache-Control': 'no-cache',
                    'x-no-ssr': '1'
                }
            }));
            root.render(tree);
        } else {
            console.log("cannot render tree - root is null");
        }
    } catch (e) {
        console.error('refresh(): Error', e);
    }
}

setCallback(refreshCallback);


```

then the relevant `client.ts` code:

```tsx
let callback: RefreshCallback | null = null;

export function setCallback(cb: RefreshCallback) {
    callback = cb;
}

export async function refresh() {
    callback?.();
}
```

So `client.ts` does not contain any references to client-only APIs in the top-level scope. Instead, the actual refresh logic is placed within the client entrypoint as a callback function, and passed to `client.ts` as a callback, keeping `client.ts` guaranteed free of client APIs at top level scope.

### Server side

As mentioned above, the server needs to be modified to send back RSC payload directly to the client if requested by the `refresh()` function. As we have seen, this is done via a custom `x-no-ssr` HTTP header. The code below, in the non-Server Function path, performs this:

```typescript
 if (noSsr) {
    return new Response(rscStream, {
        status,
        headers: {
            'content-type': 'text/x-component;charset=utf-8' // tell the client this is a component
        }
    });
} else {
    const ssrEntryModule = await import.meta.viteRsc.import<
        typeof import('./entry.ssr.tsx')
    >(
        './entry.ssr.tsx', { environment: 'ssr' }
    );


    // Render the RSC stream to the HTML using the SSR module (i.e. server-side rendering)
    let htmlStream = await ssrEntryModule.renderHTML(rscStream) as ReadableStream;

    return new Response(htmlStream, {
        headers: {
            'Content-Type': 'text/html;charset=utf-8'
        },
        status
    });
}
```
So you can see that the key difference is that if we are not SSR-ing, we send the payload directly back to the client (in our case, it will be picked up in `refresh()`), while if we are, we call the SSR endpoint as we did before and send the obtained HTML back to the client.

### The `useRefresh()` hook

We now have a working `refresh()` function. However at the moment we have to manually call `refresh()` when we get a response back from the Server Function. 

It would be nicer if we could perform auto-refresh via a `useRefresh()` custom hook, which takes an array of dependencies as a parameter and calls an effect, passing that array of dependencies on to the effect. If we pass in a property of the action state (e.g. the allocated ID in the database if we are adding a new record), then we can trigger a refresh automatically if that property changes. So here is such a `useRefresh()` hook:

```typescript
export function useRefresh<T>(dependencies?: Array<T>, callback?: () => void) {
    useEffect(() => {
        (async () => {
            await refresh();
            callback?.();
        })();
    }, dependencies);
}
```

Fairly straightforward; I have also added an optional callback to run when the refresh has completed.

This is then used in the consuming app's component as follows:

```tsx
import { useRefresh } from 'vite-rsc-example/client';
import { addSong } from '../actions';

export default function ServerFunctionsTest() {
    const [addSongState, addSongWithState] = useActionState(addSong, { id: 0 as number | bigint });

    useRefresh([addSongState.id]);
    // ... etc ...
}
```
So, a refresh is triggered when `addSongState.id` changes; it will do when the `addSong()` Server Function returns.

### Will this work?

A further change needs to be made for `useRefresh()` to work as expected - which caused me some headaches for a while and I had to call upon the Vite RSC community for explanation as it's somewhat unintuitive to figure out - thanks to @shengwei-peng for the explanation. You will get an error relating to a `null` reference when the `useEffect()` used by our `useRefresh()` hook when SSR takes place. This null reference is an internal React hook dispatcher, as discussed in [this GitHub discussion](https://github.com/vitejs/vite-plugin-react/discussions/1652).

The issue is basically that there are two copies of React around: the version used by our consuming app, and the
version used by the framework (there are still references to it even if we externalised it). The one whose hook dispatcher is initialised properly is the one used by the consuming app, with the framework version uninitialised. When the SSR is done it is using the version from the *framework* rather than the version in the consuming app, and this one will have the `null` reference. Specifying React as a peer dependency instead is effectively saying "always use the consumer app version, not the framework's". The consumer app's React will be fully initialised, and thus will not encounter this problem.




