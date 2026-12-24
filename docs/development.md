# Development

```sh
bun install
bun run dev
```

It takes a free port, fills a throwaway database with sample data and prints a link that signs you in. `--port` and `--host` pass through.

To work on a database of your own, name it on the command; it opens as it is, `.env`'s `DATABASE_PATH` being for the other commands:

```sh
export DATABASE_PATH=.data/torsel.db
bun run account:create you@example.com
bun run dev
```

The checks: `bun run format`, `bun run lint`, `bun run check`, `bun run test`.

On every push to `main` and pull request, CI runs those checks and the app build, the browser suite in 8 parallel shards, and the Nix package with the service booted in a NixOS VM. `release` is the newest commit of `main` that passed all of it, the one to deploy, and each move that changes the app publishes a signed APK.

`bun.lock` stays at `lockfileVersion` 1, the format the bun in nixpkgs reads. After a dependency change, `bun run nix:deps-hash` refreshes the hash the Nix build checks.

## Android

Install it with [Obtainium](https://obtainium.imranr.dev): add an app with the address `https://github.com/ilyasturki/torsel`. It opens on torsel.ilyasturki.com and signs in with a password or a 6-digit emailed code; Settings, Server, points it at another instance. Every change to the app publishes a new release.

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
