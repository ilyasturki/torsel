# Development

```sh
bun install
bun run dev
```

It takes a free port, fills a throwaway database with sample data and prints a link that signs you in. `--port` and `--host` pass through.

The sample includes « Discover », a space of linked tables showing what Torsel does (`scripts/discover/`). To make it in an account of any server, create a read and write token in Settings, Agents (MCP), then:

```sh
TORSEL_TOKEN=ts_… bun run discover https://torsel.example --lang fr
```

Running it again changes nothing, and `--remove` takes it out, keeping tables you added to that space. A token cannot approve a connection: approve the one it proposes on its card in Settings.

To work on a database of your own, name it on the command; it opens as it is, `.env`'s `DATABASE_PATH` being for the other commands:

```sh
export DATABASE_PATH=.data/torsel.db
bun run account:create you@example.com
bun run dev
```

The checks: `bun run format`, `bun run lint`, `bun run check`, `bun run test`.

On every push to `main` and pull request, CI runs those checks and the app build, the browser suite in 8 parallel shards, and the Nix package with the service booted in a NixOS VM. `release` is the newest commit of `main` that passed all of it, the one to deploy, and each move that changes the app publishes a signed APK.

`bun.lock` stays at `lockfileVersion` 1, the format the bun in nixpkgs reads. After a dependency change, `bun run nix:deps-hash` refreshes the hash the Nix build checks.

## Usage events

With `UMAMI_API_URL` set, the app counts screens, rows added with their taps and seconds, corrections, forms and pickers left, the assistant, refusals, script errors and slow actions (the closed list is `src/lib/core/events.ts`). `scripts/timeline.ts` prints each launch as a timeline, with taps per row and refusals. A row's `seconds` run from the first tap or key to Add, its `pause` from the form opening or the previous row to that tap; `!` marks a slip, a row 20 s in the making or another pause of 20 s. On the last day, from Umami's database:

```sh
psql "$UMAMI_DATABASE" -At -c "select coalesce(json_agg(json_build_object('name', e.event_name, 'data', (select json_object_agg(d.data_key, coalesce(d.number_value::text, d.string_value)) from event_data d where d.website_event_id = e.event_id))), '[]') from website_event e where e.website_id = '5835393c-f7c8-4233-9adc-7a69a5205b2a' and e.event_name is not null and e.created_at > now() - interval '1 day'" | node scripts/timeline.ts
```

The fake Umami of the tests answers the same script: `node scripts/timeline.ts "$UMAMI_URL/__hits?account=<id>"`.

A `script_error` names a line of a built file. From that version's checkout:

```sh
bunx vite build --sourcemap hidden   # `BUILD_TARGET=app` in front for the Android app
node scripts/where.ts <place>
```

## Android

Install it with [Obtainium](https://obtainium.imranr.dev): add an app with the address `https://github.com/ilyasturki/torsel`. It opens on torsel.app and signs in with a password or a 6-digit emailed code; Settings, Server, points it at another instance. Every change to the app publishes a new release.

To build it yourself, with the Android SDK and a phone over adb: `bun install && bun run app:install` (a debug build that starts local; uninstall the released app first, the signatures differ).

## Screenshots

The README's captures are made from the real app on sample data, in light and dark:

```sh
bun install
bun run build:server
(cd tests/e2e && bun install)
node tests/e2e/screenshots.ts
```

It needs Playwright's Chromium, as the browser suite does.
