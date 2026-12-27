# Local billing checks

Use an empty, disposable PostgreSQL database with roles `anon` and `authenticated`. Apply the migrations in filename order, then `tests/fixtures.sql`. Run PostgREST on 127.0.0.1 port 55439 against this database with `anon` as the anonymous role.

* Run `node tests/billing.mjs` for transaction and address checks.
* Run Vite on 127.0.0.1 port 55440 with the temporary configuration below and Playwright with Chromium available. Run `node tests/browser.cjs` for the two-tab test. It downloads the formal, informal and reprinted bills to /tmp.
* Each suite modifies both inventories and the latest bills. Start with a fresh database for each suite run.

The browser test uses a local proxy to expose PostgREST at the path expected by supabase-js. To run it, save this as `vite.test.local.mjs` in the project root and use `npx vite --config vite.test.local.mjs`. Keep this proxy local. It uses the anonymous role and has no Supabase Realtime server.

```js
process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:55440'
process.env.VITE_SUPABASE_ANON_KEY = 'local'
export default {
  server: {
    host: '127.0.0.1', port: 55440, strictPort: true,
    proxy: {
      '/rest/v1': {
        target: 'http://127.0.0.1:55439',
        rewrite: path => path.slice(8),
        configure(proxy) {
          proxy.on('proxyReq', req => req.removeHeader('authorization'))
        }
      }
    }
  }
}
```
