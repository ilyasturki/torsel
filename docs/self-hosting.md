# Self-hosting

## NixOS

```nix
# flake.nix
inputs.torsel.url = "github:ilyasturki/torsel";
# modules = [ torsel.nixosModules.default ];
```

```nix
services.torsel = {
  enable = true;
  environmentFile = "/run/secrets/torsel.env"; # ANTHROPIC_API_KEY=... turns on the assistant
};
```

The server listens on `127.0.0.1:3000` with its SQLite database in `/var/lib/torsel`, behind one reverse proxy by default (`trustedProxyHops = 1`). Create your account on the machine:

```sh
sudo torsel-account create you@example.com
```

Or open sign-up to the public, with sign-in mail sent through [Brevo](https://www.brevo.com) and Google sign-in:

```nix
services.torsel = {
  origin = "https://torsel.example.com"; # pins emailed links and the Google redirect
  publicSignup = true;
  emailFrom = "no-reply@example.com";
  environmentFile = "/run/secrets/torsel.env"; # BREVO_API_KEY=..., GOOGLE_CLIENT_ID=..., GOOGLE_CLIENT_SECRET=...
};
```

A lost or stolen device is signed out, with every other session, token and connected app, by `sudo torsel-account revoke you@example.com` (`bun run account:revoke` without Nix).

People sign in with a code sent by email, or with Google. Without a Brevo key the mail goes to the journal, code and link included. Google's redirect URI is `<origin>/api/auth/google`.

## The assistant

`ANTHROPIC_API_KEY` turns it on. It is metered by what it costs, each model call at its tokens and price plus $0.01 per web search: $3.30 per account and $33 across the instance in any 24 hours, about 30 typical messages per account: `aiDailyBudget`, `aiInstanceDailyBudget` (0 lifts either), and `aiUnlimited = [ "you@example.com" ]` for the accounts that skip both.

## Images

Each account keeps up to 1 GB of images, in the database: `storageMB` (0 lifts it).

## Tables filled from a link

20 sources per account and 5,000 rows each: `sourceLimit` and `sourceRowLimit`. The keys those links and connected services need are encrypted with `TORSEL_SECRETS_KEY` from the environment file, or with `/var/lib/torsel/secrets.key`, which the server makes on first start: back it up with the database.

Every option is documented in [`nix/module.nix`](../nix/module.nix).

## Run without Nix

Building needs [bun](https://bun.sh), running needs Node 24.

```sh
bun install
bun run build:server
cp .env.example .env
bun run account:create you@example.com
bun run start
```

It listens on port 3000 on every interface and reads `.env`: set `HOST=127.0.0.1` there behind a reverse proxy, and `ORIGIN` to the address people use.

## Changing the address

Set `ORIGIN` to the new address and `OLDER_ORIGINS` to the former one (`services.torsel.origin` and `olderOrigins` with the module), and have the proxy serve both, each with its own `Host` header. Nobody has to do anything at once:

- On the former address the app, the API, published views and Claude or ChatGPT connections work as before. Public pages redirect to the new one.
- Once a browser there has sent its rows up, the app offers to continue on the new address.
- Google sign-in goes through the new address, so its redirect URI is `<ORIGIN>/api/auth/google`.

To go back, swap the two values. Keep the former address listed as long as someone may still use it.
