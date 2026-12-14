# Embedding (`./gateway`)

`mcp-server-lassox/gateway` lets a host application run the tools in-process
instead of over MCP, in the same shape as `mcp-server-template`. One process
can run several gateway instances, for example one per tenant.

```ts
import { createLassoxGateway, lassoxToolCatalog } from 'mcp-server-lassox/gateway';

const gateway = createLassoxGateway({ apiKey: tenant.lassoApiKey, policy: { audit: record => log(record) } });
const result = await gateway.callTool('cvr_get_entity', { lassoId: 'CVR-1-41526374' }, { caller: 'user-1', requestId: 'r-1' });
```

The module exports:

- `createLassoxGateway({ apiKey, baseUrl?, fetchImpl?, timeoutMs?, policy? })`.
  `apiKey` is the customer's Lasso X API key, sent as the `lasso-api-key`
  header. It is required and never read from `LASSO_API_KEY`. `baseUrl`
  defaults to `https://api.lassox.com` and is never read from
  `LASSO_BASE_URL`; `timeoutMs` defaults to 30000 and is never read from
  `LASSO_TIMEOUT_MS`. A gateway instance reads no `LASSO_*` variable at all.
- `gateway.tools` (the tools enabled on the instance) and
  `gateway.callTool(name, input, { caller, requestId, lassoUserId })`. Names
  are accepted as the gateway name (`lists_index`) or the MCP server name
  (`lassox_lists_index`), in any case. Input is validated with the tool's zod
  schema before anything is sent, and unknown fields are refused. The audit
  records of the call hold `caller` only as an HMAC pseudonym (a per-process
  key) and a request id of the server's own, the same for every record of the
  call; the host's `requestId` is not written. An error is recorded as a fixed
  code (`http_<status>`, `timeout` or `error`), never as its message.
- `lassoxGatewayTools`: the definitions (`name`, `title`, `description`,
  `riskLevel`, `enabledByDefault`, `inputSchema` as JSON Schema derived from
  the zod schema the call is validated with, and `outputSchema` for a tool
  whose answer has a fixed form: today `cvr_company_profile`). A successful
  call of such a tool returns its data as `structuredContent` in that form,
  and the same data as JSON in the text. An answer that does not fit the form
  (after redaction) goes on as text only, behind a note that the call
  succeeded, without `structuredContent`.
- `lassoxToolCatalog`: the same tools, deeply frozen, with `upstream` (method
  and path template of every Lasso X request the tool may make) and `broad`
  (true when the input chooses what kind of thing is read). Hosts can build
  their own permission model from it without creating an instance.
- `GatewayConfigError` and the types (`LassoxGatewayOptions`, `LassoxGateway`,
  `InstancePolicy`, `AuditSink`, `GatewayToolDefinition`,
  `GatewayToolCatalogEntry`, `GatewayUpstreamOperation`, `GatewayToolResult`,
  `GatewayCallContext` and the JSON types).

| Tool | Risk | Default | Broad | Lasso X requests |
|---|---|---|---|---|
| `search_capabilities` | read | on | no | none |
| `cvr_search` | read | on | no | `GET /data/cvr/search` |
| `cvr_get_entity` | read | on | no | `GET /{lassoId}` |
| `cvr_company_profile` | read | on | no | `GET /{lassoId}`, `GET /{lassoId}/reports` |
| `cvr_get_entity_history` | read | on | no | `GET /{lassoId}/history` |
| `cvr_get_reports` | read | on | no | `GET /{lassoId}/reports` |
| `financial_analysis` | read | on | no | `POST /modules/reportanalysis/{lassoId}` |
| `cvr_segment_search` | read | on | no | `GET /data/cvr/search`, `GET /{lassoId}` |
| `lists_index` | read | on | no | `GET /tags` |
| `list_get_entities` | read | on | no | `GET /tags`, `GET /tags/{tagId}/entities` |
| `list_change` | write | off | no | `GET /tags`, `POST /tags/change` |
| `cvr_get_changes` | read | on | no | `GET /data/cvr/{company,person,place}/delta[/history]`, `GET /data/cvr/reports/delta` |
| `ownership_graph` | read | on | no | `POST /modules/relations/graph` |

No tool is broad: each reads one fixed kind of Lasso X data, whatever the
input. `cvr_get_changes` returns many entities at once, but only the CVR
change feed its name says; `cvr_segment_search` reads only CVR company
records. Creditsafe, Teledata, the batch read, the person network and the
related-entities read stay in the MCP server only.

**Lists.** The gateway has no user mapping from the environment. Without
`lassoUserId` in the call context, `lists_index`, `list_get_entities` and
`list_change` see and change only lists shared across the account. With
`lassoUserId` (a Lasso X user id the host has decided this caller may act as)
they also see and change that user's private lists, for that call only. The
id is never taken from tool input.

**Instance policy.** With `policy: { enableWrites, disabledTools, audit }`
the host decides the instance's policy: `list_change` runs only with
`enableWrites: true`, the disabled tools are left out of `tools` (and out of
`search_capabilities`) and refused when called, and the audit records go to
`audit` (none without it). `disabledTools` must name gateway tools. A sink
that throws on a start record refuses the call. Without `policy` the instance
has writes off, no disabled tools and no audit; `LASSO_ENABLE_WRITES` and
`LASSO_AUDIT_LOG` are never read. Every call runs in a call scope of its own
(AsyncLocalStorage), so a call made from inside another instance's call never
inherits its policy, sink, redactor, caller or list user. There is no
process-wide registry of keys.

**Results.** A successful result has `structuredContent` and one text block:
a short summary, a blank line, and the same data as compact JSON. The data
is redacted twice against the instance's key (exact value, URL- and
JSON-encoded forms and any piece of 6 characters or more, in strings, object
keys and the string form of numbers and booleans) and for credential-shaped
text before it is serialised.

**Errors.** An error result carries our own English text, never Lasso X's
response body, message, error code or help link, nor a redirect's `Location`
or the configured address. An HTTP failure reads
`Lasso X API request failed with HTTP <status>`, followed by
` | <our hint>` for 401, 402, 403, 404 and 429 and ` | retry-after=<seconds>s`
where Lasso X sends whole seconds, so a host can map it by status. Other
errors start with `Invalid input for <tool>:`,
`Unsupported Lasso X gateway tool.`, `Lasso X API responded with a redirect (HTTP <status>)`,
`Network error calling the Lasso X API`, `Lasso X API request timed out after`,
`Invalid call context:`, or the policy refusal.
An HTTP failure or a refused redirect also has
`failure: { httpStatus, requestId? }`: the status, and the vendor's request
id from a response header (`REQUEST_ID_HEADERS` in `src/errors.ts`) only when
it is a hex id of 8 to 64 characters (one run of hex digits, or groups of
four or more joined by single hyphens, as in a UUID) and does not hold the
shape of a personal number, so a host can count failures without reading
their text. Other errors have none.

**Key admission and the sink check.** A gateway accepts only a key of
printable ASCII (0x21-0x7E) of at least 16 characters that shares no piece
of 6 characters with a string literal in `src/`
(`src/fixed-corpus.generated.ts`, kept up to date by a test), with the fixed
fallbacks (`src/fallbacks.ts`) or with the tool list. A refused key throws
`GatewayConfigError` when the gateway is created, before anything is built
or sent; the refusal is a fixed text that holds no piece of the key, and
every error a gateway throws has no `cause` and a `stack` of only
`name: message`. As the very last step, every output (the tool list, each
result as a whole, each audit record) is checked in its final form, and one
that still holds a piece of the key is replaced by a fixed fallback.
Residual risk: Lasso X echoing the key back otherwise transformed (split into
pieces shorter than 6 characters, reversed, hashed) is not recognised; such
data reaches only the tenant whose key it is.
