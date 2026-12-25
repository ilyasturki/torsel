# How it works

Torsel keeps your data in tables and shows each table the way the moment needs it: a grid on the desk, a one-thumb entry screen at the gym, cards to browse or a chart to see where it is going. Claude builds the tables and views from a sentence, and any MCP client can read and write them.

It works offline. Every device keeps a full copy of your data and syncs with a server when one is around. After one visit the web app opens with no network, and a Chromium browser can install it. It speaks English and French, following the system's language.

## Tables and views

A base holds tables. A field is text or long text, a number, an amount of money, a percentage, a rating, a duration, a date with or without a time, one choice or several, a check, a link to another table, a URL, an email, a phone number, images, or a formula, which is a SQLite expression over the row such as `"Poids" * (1 + "Reps" / 30.0)`. A file pasted or dropped on the app imports as a table, each column's type guessed. Each table has views:

- **Grid** shows every row, editable in place, with filters, colour rules, totals, and rows grouped by a field with subtotals.
- **Entry** adds a row, prefilled from the last row with the same key (the same exercise, the same category), with steppers on numbers.
- **List** groups rows into cards by a field.
- **Chart** draws bars or a line of an aggregate, by day, week or month, with an optional rolling average.

The assistant's thread, opened beside your table, and the MCP server share one set of tools. In the app, every change it makes applies at once and shows in the thread as a card with its own undo. An outside address you neither wrote nor approved opens without a question when it is clearly harmless. By default it may also carry something from a table, such as a title, to search a fixed list of known sites (Wikipedia, TMDB, Open Library…), but never a password, a key or a private link it recognizes. Table data for any other site, or a doubt, asks first. Settings can make it always ask.

SQLite runs as WebAssembly on every device and on the server, so a formula gives the same number everywhere.

## Name suggestions

A text field can suggest real things as you type a name, the pick filling other fields: places from OpenStreetMap and the French company register, foods from Ciqual and Open Food Facts, books from Open Library, films from Wikidata. A field used as an address suggests streets from the Base Adresse Nationale, from OpenStreetMap outside France, and its rows open in Maps.

### Connected services

A field can also suggest from a service you connect: an https API that answers JSON, described by its link with `{{query}}` where the typed words go, the paths to read and the fields they fill, with a key in a header, the query or a Bearer token if it needs one. Write it in Settings, or say what you want to the assistant or an MCP client, which tries it once and proposes it: you see the host, what is sent and an example result, then approve and type the key. A key is stored encrypted, sent only to that host, and never shown again. A connected service suggests only on your own tables.

## Sharing a table

Share, in a table's menu, invites people by email, each to view the table or to edit its rows. The invitation waits on their home, with the owner's address and the table's name, and the email's link opens it; an address without an account finds it once it signs up. Nothing else of the table reaches them before they accept. Then it shows on their home under the owner's name and works offline there like their own. The rows stay in the owner's account and its images count on the owner's storage.

- The Share dialog says who hasn't answered yet and who declined.
- Only the owner changes the table, its fields and its views. A guest's sorts, filters and column widths stay on their device.
- A guest's assistant and MCP clients reach the table with the guest's rights.
- Rows deleted by a guest are listed in the owner's Settings, with who deleted them.
- Removing someone takes the table off their devices at their next sync. A guest can also leave it, from the table's menu.
- A table with link fields, or a formula reading another table, can't be shared yet.

## Publishing a view

Publish to web, in a view's menu, makes a read-only link to a Grid, List or Chart, at `/v/<token>`. The server sends only what the view shows: the rows its filters keep and the fields it doesn't hide, formulas and chart figures already computed, fresh ids, and only the images the view names. The page asks search engines not to index it. Unpublish ends the link; the owner can copy it again until then.

## Images

An image field takes uploads, or a URL the server fetches once; the assistant and MCP clients add images by URL too. Each account keeps up to 1 GB of images, in the database, a limit [the server sets](self-hosting.md#images). An image taken out of its row is deleted after 30 days; a deleted row or table keeps its images. Settings lists the deleted tables, bases and assistant threads, each one tap from coming back: a thread for 30 days, the rest with no limit.

## Tables filled from a link

A table can fill itself from a link (CSV, TSV, JSON, Excel, RSS, Atom) or an API, with a key in a header or the query, Bearer or Basic, following its pages by `Link` header or a next URL in the body. The server refreshes it by hand, hourly or daily, and a failed run deletes nothing. Presets read a Letterboxd RSS feed, a published Google Sheet and GitHub. The fields from the source are read only, the ones added beside them stay editable, and "Stop syncing" keeps the rows.
