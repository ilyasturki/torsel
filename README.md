<h1>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo-light.svg" alt="Torsel" height="40">
</picture>
</h1>

Torsel is a spreadsheet you just ask: it keeps your data in tables and shows each one the way the moment needs it.

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/screenshots/home-narrow-dark.webp">
  <source media="(max-width: 600px)" srcset="docs/screenshots/home-narrow-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.webp">
  <img src="docs/screenshots/home-light.webp" alt="The list of tables: expenses, body weight, runs, workouts and books, each with its last entry, latest figure and trend">
</picture>

## Log from a phone

A table's Entry view fills in what you did last time, so a set at the gym is a couple of taps. It works with no network and syncs when the server is back.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/phone-dark.webp">
  <img src="docs/screenshots/phone-light.webp" alt="The entry form of a workout table on a phone, above the latest sets" width="320">
</picture>
</p>

## Work on it at a computer

Edit cells in place, sort, filter, colour rows, total a column, group rows. Formulas are SQLite expressions.

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/screenshots/table-narrow-dark.webp">
  <source media="(max-width: 600px)" srcset="docs/screenshots/table-narrow-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/table-dark.webp">
  <img src="docs/screenshots/table-light.webp" alt="A table of expenses with coloured categories and a total">
</picture>

## Follow a goal

A chart draws a count, sum or average by day, week or month, with a rolling average and a goal line.

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/screenshots/chart-narrow-dark.webp">
  <source media="(max-width: 600px)" srcset="docs/screenshots/chart-narrow-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/chart-dark.webp">
  <img src="docs/screenshots/chart-light.webp" alt="A line chart of body weight over ten weeks with a goal">
</picture>

## Share a table

Invite someone by email to one table, to view it or to edit its rows. They see it once they accept. Nothing else in your account is shared.

## Talk to it from Claude

Claude, ChatGPT or any other MCP client can read and write your tables. Each change appears in Torsel as a card, with Undo.

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/screenshots/claude-narrow-dark.webp">
  <source media="(max-width: 600px)" srcset="docs/screenshots/claude-narrow-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/claude-dark.webp">
  <img src="docs/screenshots/claude-light.webp" alt="A table beside the two changes Claude made: two rows added and a chart view created">
</picture>

## Get started

**In the browser:** sign up at [torsel.ilyasturki.com](https://torsel.ilyasturki.com).

**On Android:** in [Obtainium](https://obtainium.imranr.dev), add an app with the address `https://github.com/ilyasturki/torsel`. To use your own server, Settings, Server.

**From Claude Code:**

```sh
claude mcp add --transport http torsel https://torsel.ilyasturki.com/api/mcp
```

Then `/mcp` opens the sign-in and consent page. Claude.ai and ChatGPT take the same URL.

**On your own server:** a NixOS module, or bun and Node 24. See [self-hosting](docs/self-hosting.md).

## Documentation

- [How it works](docs/how-it-works.md): fields, views, sharing, images, tables filled from a link, the assistant
- [Self-hosting](docs/self-hosting.md): NixOS options, running without Nix
- [MCP](docs/mcp.md): signing in, tokens, the tools and their limits
- [REST API](docs/api.md)
- [Development](docs/development.md): running it, checks, the Android build, screenshots

[MIT license](LICENSE).
