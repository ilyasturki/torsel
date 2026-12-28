# MCP

The server speaks MCP over Streamable HTTP at `/api/mcp`, statelessly, to clients on the 2026-07-28 revision and to those still on the 2025 ones. Claude Code connects by signing in, with no token to copy:

```sh
claude mcp add --transport http torsel https://your-instance/api/mcp
```

Then `/mcp` in Claude Code opens Torsel's consent page in the browser. Claude.ai, ChatGPT and the other clients that sign in take the same URL.

Torsel is its own OAuth 2.1 server. A client finds it from the endpoint's 401, which points to the protected resource metadata (RFC 9728) and the server metadata (RFC 8414). It identifies itself by the URL of its metadata document, or by registering (RFC 7591), and signs in with PKCE. The consent shows the app, where it returns and the account, and can narrow the access to read only. The client gets a one-hour token valid only on the resource it named (RFC 8707), `/api/mcp` when it names none, and a refresh token that changes at each use; a refresh token used twice ends the connection. Settings lists each app with the day it was last used and disconnects it. Changing the password ends every connection.

Sign-in needs `ORIGIN` on https, or on localhost; without it, tokens are the only way in. The server fetches a client's metadata document, like the links tables fill from, from public addresses only: `TORSEL_FETCH_PRIVATE=1` lets it reach loopback and private ones too, for an instance that lives on a LAN.

Scripts and clients that don't sign in use a token. Create one in Settings, under « Torsel in your apps », Other (« Access tokens » on a server with no public https address), then:

```sh
claude mcp add --transport http torsel https://your-instance/api/mcp \
  --header "Authorization: Bearer ts_..."
```

A token reads only, or reads and writes, and can expire after 30, 90 or 365 days. It reaches `/api/mcp` and the REST API, and nothing else. Settings lists each token with the day it was last used, and revokes it.

The 27 tools are the assistant's own, minus the four that need a screen or an attachment, plus `undo`, `add_photo` and `get_photo`. Each write shows in the app as a card in a conversation named after the token, where it can be undone. A read-only token sees `list_bases`, `describe_base`, `query`, `get_photo` and `list_services`. `connect_service` only proposes a connected service: the person approves it, and types its key, in the app. `update_source` likewise leaves a card for a new link or the end of a table's syncing. An address the account has not approved yet, a link to read or an image to fetch, goes through on its own when it is clearly harmless: the server compares it with what the tables hold, then asks a small model about the ones its rules leave open, showing it the address and the action only. By default an address on a fixed list of known sites (`KNOWN` in `src/lib/server/agent/weigh.ts`: search APIs and image hosts that show nobody which addresses were called) may carry table data without a yes. A recognized password, key, sign-in or private part of a link never does. Table data for any other site, or an address still in doubt, waits for the person's yes on such a card. Without `ANTHROPIC_API_KEY` every address the rules leave open waits too. "Always ask", in Settings, makes every such address wait. Every tool declares its input and output schemas and its annotations. Unknown keys are refused, and a refused call says what to change and writes nothing. `query` runs one SELECT in a worker thread and stops after 500 ms; a page holds up to 200 rows, and its `next` is the `offset` of the following page.

Each token makes at most 120 calls a minute (`TORSEL_MCP_CALLS_PER_MINUTE`, 0 for no cap). A browser page reaches the endpoint only from the server's own origin or one listed in `CORS_ORIGINS`.

`bun run test:e2e mcp.spec.ts` runs the MCP conformance suite against both revisions, with each scenario Torsel does not serve listed and explained in `tests/e2e/mcp-baseline-*.yml`, then Inspector's `--strict` schema check.
