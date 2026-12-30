# Creating a Vite-based RSC framework

This repo contains a series of tutorials on how to develop your own Vite-based RSC framework, based on my own experimentation.

## Why?

I've been aware of RSCs for some time now, what they are, and how they relate to Server-Side Rendering (SSR) - and have used them in frameworks such as Viktor Lázár's (sadly now archived) excellent [@lazarv/react-server](https://github.com/lazarv/react-server). However I have always treated their detailed, internal workings as something of a black box and I am keen to gain a greater understanding of how they work.

This experiment has also been triggered by `@lazarv/react-server` being archived, which (if it does not resume development) means I may need to explore other alternatives for RSC development.

I could use alternative frameworks to `@lazarv/react-server`, but I thought I would use the opportunity to dive a bit deeper into RSCs and how they work, by creating a basic "framework" from the ground up. The Vite RSC plugin `vite-plugin-rsc` gives a good head start into RSC development, implementing the fundamentals while still allowing you to have a lot of scope in how you design your framework.

Also I have my own ideas about what would make a "perfect" framework for my way of thinking, and I thought it might be fun to attempt to make such a framework happen!

## What framework would I want to build and use?

Having used, or at least played around with, two or three RSC frameworks I have a clear idea in my head as to what would make a good framework for my own preferences. 

One thing I do like about most frameworks is that they offer a filesystem-based router for your RSCs - so I would like to feature that. However one feature of many frameworks is that they often implement their own solutions to such things as middleware or API endpoints, which means extra things to take on board when using the framework. My own preference would be to use a standard server-side router (e.g. Express, Hono) for these - and devote the RSC framework, or micro-framework, to handling the RSCs themselves. 

I'd also want easy access to the request, its URL, and its headers from the RSCs, allowing easy interoperability between the server-side router and RSC handler. Thus, trying to create this would make an interesting challenge to create from the ground up.

I would also obviously want to include server functions (server actions).

So to summarise the micro-framework produced contans the following:

- Filesystem-based router;
- Server functions;
- Easy access to request and header data from the RSCs;
- but with API endpoints, middleware, authentication etc handled by the server-side routing library.


The tutorial comes in multiple stages, each with their own README. As a **disclaimer**, I would like to apologise
in advance if any of the explanations are inaccurate: I was using the results of my own experimentation and
piecing together small and scattered pieces of documentation. Please do open a PR if any of the tutorials need clarification or correction.

1. [Create a basic RSC server](1-basic-vite-rsc-server/README.md), based on Josh Wilson of Aha! Engineering's work.
2. [Create a proof-of-concept for a micro-framework, integrating with Express](2-with-express/README.md).
3. [Creating an installable NPM package of the framework](3-npm-package/README.md) - completed for production mode.
4. [Implementing a dev server](4-with-dev-server/README.md)
5. [Implementing Server Functions](5-with-server-functions/README.md)

## End product

The tutorial will produce working prototype framework, supporting:

- Express integration;
- Simple filesystem router;
- Server Functions;
- a `refresh()` function and accompanying `useRefresh()` hook, which came about through realisation that I needed an easy way to refresh the component tree if the database contents changed as a result of a Server Action.

## Key points

A number of points are perhaps not so immediately apparent and required quite a bit of experimentation and/or asking online. Key things to understand, some of which might not be obvious, are:

1. The Vite RSC plugin works with three different Vite *environments*: RSC, SSR and client. When you build a Vite RSC app, three separate bundles are generated, one for each environment. The `import.meta()` calls within the entry points are instructions to Vite to switch environment, and are not present in the produced bundles. Consequently, you must not try and build a bundle of the entrypoints before you build your app, as you will lose all the environment-switching calls. You should instead trigger the RSC build from your own app, which then generates multi-file bundles containing your components built for the correct environment. The RSC bundle thus produced will export your RSC entry function ready to be called from your server environment.

2. It's important to use externalisation where appropriate. For starters, externalising the big dependencies (such as React) makes the framework's bundle very small and lean. But secondly and more subtly, if the framework uses Node built-in modules (beginning with `node:`), such as `createRequire()` and `require.resolve()`, Vite will create stubs for browser-based environments as polyfills. This will occur even if the intended consumer is a server app, and as a result, when the server app (legitimately) tries to use the imports, it will get these browser stubs instead. So you should externalise all Node built-in modules in the framework.

3. You need to be very careful that no browser APIs are included at module scope when building your framework's client exports. If they are, client components could potentially import these, and as even client imports are rendered server-side with SSR, the server will error when it encounters these browser APIs. Keep your module's client export(s) free of such calls, and only use them in the client entrypoint. The client entrypoint can then pass code into the client export module(s) by means of a callback; ensure your client export module(s) do not import the client entrypoint, as this will typically contain client calls at module scope.

4. The most subtle and most difficult problem was the existence of multiple copies of React (in the consuming app and in the framework), where only the consuming app's copy had an initialised hook dispatcher. The framework's copy did not, but was being used within SSR. Ensuring `react` and `react-dom` are peer dependencies will ensure that only one copy of React exists, and is shared between consuming app and framework.
