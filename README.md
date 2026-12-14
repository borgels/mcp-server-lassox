# mcp-server-lassox

A [Model Context Protocol](https://modelcontextprotocol.io) server for the Lassox CVR API. It lets Claude, or any other MCP-capable assistant, look up Danish companies, production units and people in the Central Business Register (CVR): who owns and runs a company, its annual report figures, credit rating, phone numbers and what has changed. Useful for sales, credit checks, onboarding of customers and suppliers, and keeping a CRM up to date.

This is an independent, unofficial project. It is not developed, endorsed or supported by Lasso X.

> "Lassox" / "Lasso X" and the CVR API are referenced only to describe what this
> server talks to. You need your own Lassox API key, and use of the Lassox API is
> subject to Lassox's own terms.

- **Read-only CVR data.** The one change it can make, adding companies to or removing them from your Lassox lists, is off unless you turn it on.
- **Answers in one call.** Many companies at once, ownership graphs, and segments by industry, size and area.
- **Built to be run for others.** The API key is never a tool argument, is kept out of errors and logs, and a host can embed the tools for many tenants.

## What you can ask

The answers below are shortened. The companies, people and numbers are made up.

**"Look up Nordlys Byg ApS."**
> Nordlys Byg ApS, CVR 41526374, is an active ApS in Aarhus (construction), founded 2016, with 23 employees. CEO Mette Holm; owned 100 % by Nordlys Holding ApS. Last year gross profit 9.4 million DKK, profit 1.2 million, equity 4.8 million.

Uses `cvr_company_profile`: the essentials of one company and its last two annual reports, in a fixed form (`outputSchema` and `structuredContent`).

**"Who owns Nordlys Byg ApS, and who is the ultimate owner?"**
> Nordlys Byg ApS is owned 100 % by Nordlys Holding ApS, which is owned 60/40 by Mette Holm and Jonas Berg. Mette Holm is the ultimate owner.

Uses `cvr_get_ownership_graph` with `ultimateOwners`.

**"How did Fjordhavn Logistik A/S do in its last two annual reports?"**
> Gross profit rose from 18.2 to 21.7 million DKK, EBITDA from 3.1 to 4.0 million, and the number of employees from 34 to 41. Equity ratio 38 %.

Uses `cvr_get_reports` and `lassox_financial_analysis`.

**"Is it safe to give Westbay Trading ApS 30 days' credit?"**
> Creditsafe rates it B (moderate risk), down from A last year, with a suggested credit limit of 150,000 DKK.

Uses `creditsafe_get_rating`.

**"Find manufacturing companies with more than 50 employees around Aarhus."**
> 27 companies match in the postal codes 8000-8270, among them Aros Metal A/S (120 employees) and Østjysk Plast ApS (64).

Uses `cvr_segment_search`.

**"Which of the companies on our 'Key accounts' list changed management or address this month?"**
> 3 of 48: Havblik ApS has a new CEO, Kronborg Data A/S moved to Copenhagen, and Lysgaard Foods ApS went into liquidation.

Uses `lassox_lists_index`, `lassox_list_get_entities` and `cvr_get_changes`.

**"Who is behind the phone number +45 10 20 30 40?"**
> It belongs to Sundby Rengøring ApS, CVR 41526374, in Odense.

Uses `teledata_lookup_phone`.

## What it covers

| Area | Tools |
|---|---|
| Search and records | `cvr_search`, `cvr_company_profile`, `cvr_get_entity`, `cvr_batch_get_entities`, `cvr_get_entity_history`, `cvr_get_related` |
| Accounts and credit | `cvr_get_reports`, `lassox_financial_analysis`, `creditsafe_get_rating` |
| Owners and networks | `cvr_get_ownership_graph`, `cvr_get_network` |
| Phone numbers | `teledata_get_company_phones`, `teledata_lookup_phone` |
| Segments, lists and changes | `cvr_segment_search`, `lassox_lists_index`, `lassox_list_get_entities`, `lassox_list_change` *(opt-in)*, `cvr_get_changes` |
| Help | `lassox_search_capabilities` finds the right tool for a question |

Report PDFs, monitoring, webhooks and other non-CVR Lassox APIs are out of scope. Some tools use Lassox modules that may need a separate subscription. Details and examples for every tool are in [docs/tools.md](docs/tools.md).

## Quick start

Requires Node.js 22 or later and a Lassox API key. Build from source:

```bash
git clone https://github.com/borgels/mcp-server-lassox.git
cd mcp-server-lassox
npm ci
npm run build
# the stdio server is then: node dist/transports/stdio.js
```

Claude Code:

```bash
claude mcp add lassox \
  --env LASSO_API_KEY=<key> \
  -- node /absolute/path/to/mcp-server-lassox/dist/transports/stdio.js
```

Claude Desktop or Cursor, or any client that starts stdio servers:

```json
{
  "mcpServers": {
    "lassox": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-lassox/dist/transports/stdio.js"],
      "env": {
        "LASSO_API_KEY": "your-api-key",
        "LASSO_TIMEOUT_MS": "30000"
      }
    }
  }
}
```

All settings, the HTTP server and how lists are tied to a user are in [docs/configuration.md](docs/configuration.md).

## Security in short

- Every caller acts with one shared Lassox API key. Put per-user access control in a gateway in front of the server.
- The key is read from the environment only, never accepted as a tool argument, sent only to the Lassox API, and kept out of errors and the audit log.
- CVR data is read-only. Changing list membership is off by default, and each caller sees only shared lists and their own.
- CVR records name people, which reaches the language model your client uses.

The security model is in [docs/security.md](docs/security.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Documentation

- [docs/tools.md](docs/tools.md): scope, every tool with examples, and rate limits.
- [docs/configuration.md](docs/configuration.md): settings, the HTTP server, and lists and caller identity.
- [docs/security.md](docs/security.md): security model and audit.
- [docs/embedding.md](docs/embedding.md): running the tools inside your own application (`./gateway`).
- [docs/development.md](docs/development.md): checks, the live smoke test and API sources.
- [CHANGELOG.md](CHANGELOG.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## License

The code is source-available under the [Functional Source License, Version 1.1, ALv2 Future License](LICENSE) (FSL-1.1-ALv2).

In plain words:

- **Allowed:** reading the code, running it, changing it, using it inside your own organisation (also commercially), using it for non-commercial education and research, and contributing changes back.
- **Not allowed:** making it, or something built from it, available to others as a commercial product or service that competes with it, for example a hosted service with the same functionality.
- **Becomes Apache-2.0:** each version is also licensed under the Apache License 2.0 from two years after it is released.
- **Earlier versions:** versions released before 0.8.0 were licensed under Apache-2.0 and remain so.

The terms in [LICENSE](LICENSE) are what apply; this summary does not replace them. See also [NOTICE](NOTICE).
