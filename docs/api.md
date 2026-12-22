# REST API

`/api/v1` reads and changes the same data over plain HTTP, through the same tools: bases, a base's schema, rows (list, add, change, delete, one or many), a read-only SQL `query`, and `/api/v1/changes?base=&since=`, a feed of what changed in a base since a cursor, for polling triggers in n8n, Zapier or Make. The OpenAPI 3.1 document at `/api/v1/openapi.json` is generated from the tools' schemas and imports into Postman, Insomnia or any OpenAPI client; `/docs/api` shows it.

```sh
curl -H "Authorization: Bearer ts_..." https://your-instance/api/v1/bases/Gym/tables/Sets/rows
```

It takes a token from Settings or an OAuth access token whose resource is `https://your-instance/api/v1`, in the `Authorization` header only: the session cookie is no credential there, so any origin may call it. Each token makes at most 300 requests a minute (`TORSEL_API_CALLS_PER_MINUTE`, 0 for no cap), then gets 429 with `Retry-After`.
