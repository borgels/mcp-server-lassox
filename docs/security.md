# Security

## Security model

- The server calls Lassox with one shared API key. Every caller acts with that key's access; forwarded identity (`LASSO_TRUST_FORWARDED_USER`) is only used to choose which private lists are visible.
- Per-user authorization belongs in an identity-aware proxy or gateway in front of this server. `MCP_HTTP_TOKEN` only authenticates that caller; the proxy must strip `X-MCP-User` from client traffic and set it itself.
- Tool access is not data access: disabling a tool limits what an agent can call, not what the API key can read.
- The HTTP server does not terminate TLS. Run it on a private network or behind a TLS-terminating proxy.
- Upstream redirects are never followed, so `lasso-api-key` is only sent to `LASSO_BASE_URL`.

## Security And Audit

- The MCP server reads `LASSO_API_KEY` only from its environment; an embedded
  gateway takes the key only from its options (see [Embedding](embedding.md)).
- API keys are never accepted as tool arguments.
- Errors are our own texts with the HTTP status (`Lasso X API request failed with HTTP <status>`); Lasso X's response bodies (`errorMessage`, `friendlyError`, `errorCode`, `helpLink`) are never read into an error. Error formatting also redacts the configured key by value as well as `lasso-api-key`, `LASSO_API_KEY`, and bearer/`apiKey`-style secret material. A successful answer that is not JSON is refused.
- CVR data is strictly read-only. The single write tool, `lassox_list_change`, only changes Lassox list membership, is off unless `LASSO_ENABLE_WRITES=true`, is separately allowlisted in the policy module and annotated `readOnlyHint: false`.
- List reads and changes are restricted to the lists visible to the caller (shared lists plus the caller's own); caller-supplied user ids are not accepted.
- Caller-supplied identifiers used in URL paths are rejected if they are empty, `.`/`..`, or contain `/`, `\`, `?`, `#` or encoded dots/slashes.
- If `LASSO_AUDIT_LOG` is set, each tool call writes JSONL audit events with timestamp, request id, tool name, action, target hash, status, and an error code (`http_<status>`, `timeout` or `error`), never the error's text. Raw search/entity inputs and API keys are not written to the audit log.
- Report suspected vulnerabilities privately to <security@borgels.com>. Do not
  include API keys, personal data, or other secrets in public GitHub issues.
