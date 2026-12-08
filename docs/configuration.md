# Configuration

## Setup

Install dependencies and build the CLI:

```sh
npm install
npm run build
```

Set your Lassox API key in the MCP server environment. The server sends it as the documented `lasso-api-key` header and never accepts API keys as tool arguments.

```sh
export LASSO_API_KEY="your-api-key"
```

Optional hardening settings:

```sh
export LASSO_TIMEOUT_MS=30000
export LASSO_AUDIT_LOG="/absolute/path/to/lassox-audit.jsonl"
```

List access and writes (see [Lists and caller identity](#lists-and-caller-identity)):

```sh
export LASSO_ENABLE_WRITES=false            # set to true to enable lassox_list_change
export LASSO_DEFAULT_USER_ID=""             # single-user deployments: whose private lists are visible
export LASSO_TRUST_FORWARDED_USER=false     # HTTP behind a trusted gateway only
export LASSO_USER_MAP="alice@example.com=lassox-user-id"
```

## Claude or Cursor during development

During development, you can point the command at `npm`:

```json
{
  "mcpServers": {
    "lassox": {
      "command": "npm",
      "args": ["run", "dev", "--prefix", "/absolute/path/to/mcp-server-lassox"],
      "env": {
        "LASSO_API_KEY": "your-api-key",
        "LASSO_AUDIT_LOG": "/absolute/path/to/lassox-audit.jsonl"
      }
    }
  }
}
```

## Optional HTTP Server

The local stdio transport is the default for agent compatibility. A small Streamable HTTP entrypoint is also available:

```sh
PORT=3000 LASSO_API_KEY="your-api-key" npm run dev:http
```

By default the HTTP server binds to `127.0.0.1`, limits request bodies to 10 MiB
and allows browser CORS only from loopback origins. It refuses to start on any
other bind address, or with `MCP_ALLOW_ANY_ORIGIN=true`, unless `MCP_HTTP_TOKEN`
is set.

| Variable | Default | Meaning |
|---|---|---|
| `MCP_HTTP_HOST` / `HOST` | `127.0.0.1` | Bind address. |
| `PORT` | `3000` | Listen port. |
| `MCP_HTTP_TOKEN` | – | Bearer token required on `/mcp`. At least 32 printable ASCII characters, e.g. `openssl rand -hex 32`. Required for any non-loopback bind and with `MCP_ALLOW_ANY_ORIGIN=true`. |
| `MCP_HTTP_ALLOW_UNAUTHENTICATED` | `false` | Serve a non-loopback bind without a token (only when access is restricted by other means). |
| `MCP_ALLOWED_ORIGINS` | localhost origins | Comma-separated exact `Origin` values allowed. Requests without `Origin` (server-to-server) are allowed. |
| `MCP_ALLOW_ANY_ORIGIN` | `false` | Allow every origin (requires `MCP_HTTP_TOKEN`). |
| `MCP_ALLOWED_HOSTS` | – | Comma-separated host names accepted in the `Host` header. Without it, a loopback bind only accepts localhost names and no check is done on other binds. |
| `MCP_MAX_BODY_BYTES` | `10485760` | Maximum request body. |
| `MCP_AUTH_FAILURE_LIMIT` | `20` | Failed authentication attempts per client address and window before further failures get 429; `0` disables. Valid tokens are never throttled. |
| `MCP_AUTH_FAILURE_WINDOW_MS` | `60000` | Window for the limit above. |

`GET /healthz` answers `{"status":"ok"}` without authentication. 401 responses carry
`WWW-Authenticate: Bearer`; invalid JSON gets 400. The server shuts down gracefully on SIGTERM/SIGINT.

The MCP endpoint is `POST http://127.0.0.1:3000/mcp`.

`MCP_HTTP_TOKEN` is compared in constant time. When `LASSO_TRUST_FORWARDED_USER=true`
the server refuses to start unless `MCP_HTTP_TOKEN` is set, and every request
must carry a non-empty `X-MCP-User` header (otherwise `401`).

## Lists and caller identity

Lassox lists are either shared across the account or private to a Lassox user.
The API key can read any user's private lists, so this server never accepts a
user id from the caller. Instead:

- **Behind a trusted gateway (HTTP)**: set `LASSO_TRUST_FORWARDED_USER=true`
  and `MCP_HTTP_TOKEN`. The gateway-verified `X-MCP-User` email is mapped to a
  Lassox user id via `LASSO_USER_MAP` (`email=userId` pairs separated by commas,
  or a JSON object). Mapped callers see shared lists plus their own private
  lists; unmapped callers see shared lists only; requests without the header
  are rejected.
- **Single-user deployments (stdio or HTTP without forwarded identity)**:
  shared lists only, plus the private lists of `LASSO_DEFAULT_USER_ID` if set.
- **Gateway export** (`mcp-server-lassox/gateway`): no mapping from the
  environment (`LASSO_USER_MAP`, `LASSO_DEFAULT_USER_ID` and
  `LASSO_TRUST_FORWARDED_USER` are not read). Without a Lasso X user id from
  the host only shared lists are visible and changeable; the host may name one
  per call with `callTool(name, input, { lassoUserId })` (see
  [Embedding](embedding.md)).

`lassox_list_get_entities` and `lassox_list_change` check every list id against
the caller's visible lists before calling Lassox and fail closed otherwise.
