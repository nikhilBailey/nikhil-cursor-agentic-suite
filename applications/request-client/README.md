# Request Client

Small local React app for the **YAML source directory** layout (replacing Postman Desktop). It loads collections and environments from disk, watches for changes, writes environment edits back to YAML, obtains OAuth2 tokens from saved authorization configurations, and sends HTTP requests through a dev-server proxy to avoid browser CORS limits.

## Run

```bash
cd applications/request-client
npm install
export REQUEST_CLIENT_SOURCE_DIR="/path/to/source_directory"
npm run dev
```

Or double-click `scripts/dev.command` after setting `REQUEST_CLIENT_SOURCE_DIR` in your environment (or in the script).

Open the URL Vite prints (typically `http://localhost:5173`).

On macOS you can double-click `scripts/dev.command` in this folder (or symlink it to the Desktop) to start the dev server and open the browser.

## Usage

1. **Suite folder** — click **Suite folder** and set the path to the directory that holds your `*.postman_collection.json` and `*.postman_environment.json` files (for example `~/collections/postman` or any absolute path). The path is saved in `.request-client/config.json` on disk and reloads when you restart the dev server.
2. The app loads every matching JSON file in that folder and **watches for file changes** on disk.
3. **Authorize** — the Authorize tab saves named configurations for this suite. Each one is either `client_credentials` or `authorization_code`. Client secrets are written to `sensitive/authorizations/<name>.client-secret` and are left out of the yaml file. The Authorize button uses the saved configuration selected on that tab (or the mapping in `suite.groups.yaml` for the active collection). Set **Token environment key** when the access token should be stored in a named environment variable; leave it blank to use the default for that grant. Values may be pasted literally or written as `{{variables}}` from the active environment.
4. Pick a request in the sidebar and **Send**.
5. Test scripts on requests run after each response and can update environment variables via `pm.environment.set`.

Bearer tokens and in-session environment edits are stored in browser `localStorage`. Collection and environment **definitions** come from the suite folder while it is configured; the app does not write back to those JSON files. If no suite folder is set, you can still use **Import collection** / **Import environment**.

## Scripts

```bash
npm run test
npm run build
```

Proxy endpoint: `POST /api/proxy` with JSON body `{ method, url, headers, body, clientCert? }`. Only `http:` and `https:` URLs are allowed. When the active environment sets both `mtls-cert` and `mtls-key` to PEM file paths, the proxy presents that client certificate on HTTPS requests.