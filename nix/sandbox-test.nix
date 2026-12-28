# The module's own unit, hardening included, through what production does first: an account,
# outbound downloads, database writes and an image ingest.
# The VMs have no route out, so 11.0.0.0/24 stands for the public internet.
{ self }:
{ pkgs, ... }:

let
  site = pkgs.runCommand "torsel-sandbox-site" { } ''
    mkdir "$out"
    cp ${../static/icon-192.png} "$out/poster.png"
    printf 'Title,Year\nHeat,1995\n' > "$out/films.csv"
  '';
in
{
  name = "torsel-sandbox";

  nodes.web = {
    networking.interfaces.eth1.ipv4.addresses = [
      {
        address = "11.0.0.2";
        prefixLength = 24;
      }
    ];
    networking.firewall.allowedTCPPorts = [ 80 ];
    systemd.services.site = {
      wantedBy = [ "multi-user.target" ];
      after = [ "network-addresses-eth1.service" ];
      serviceConfig.ExecStart = "${pkgs.python3}/bin/python3 -m http.server 80 --bind 11.0.0.2 --directory ${site}";
    };
  };

  nodes.app = {
    imports = [ self.nixosModules.default ];
    virtualisation.memorySize = 2048;
    networking.interfaces.eth1.ipv4.addresses = [
      {
        address = "11.0.0.1";
        prefixLength = 24;
      }
    ];
    networking.hosts."11.0.0.2" = [ "site.example" ];
    environment.systemPackages = [
      pkgs.curl
      pkgs.sqlite
    ];
    services.torsel = {
      enable = true;
      origin = "http://localhost:3000";
    };
  };

  testScript = ''
    import json
    import shlex

    email = "sandbox@example.org"
    database = "/var/lib/torsel/torsel.db"

    def request(path, body, token=None, accept="application/json"):
        headers = [
            "content-type: application/json",
            f"accept: {accept}",
            "x-forwarded-for: 11.0.0.9",
        ]
        if token is not None:
            headers.append(f"authorization: Bearer {token}")
        flags = " ".join(f"-H {shlex.quote(header)}" for header in headers)
        data = "" if body is None else f"-d {shlex.quote(json.dumps(body))}"
        out = app.succeed(
            f"curl -sS --max-time 60 -w '\\n%{{http_code}}' {flags} "
            f"{data} http://127.0.0.1:3000{path}"
        )
        answer, _, status = out.rpartition("\n")
        return int(status), answer

    def call(path, body, token=None, expect=200):
        status, answer = request(path, body, token)
        assert status == expect, f"{path}: {status} {answer}"
        return json.loads(answer)

    def approve_cards(device):
        for thread in call("/api/ai/threads", None, device):
            at = f"/api/ai/threads/{thread['id']}"
            for action in call(at, None, device)["actions"]:
                if (action["connection"] or {}).get("ask") == "reach":
                    status, answer = request(f"{at}/actions/{action['id']}", {}, device)
                    assert status == 204, f"approval: {status} {answer}"

    def tool(name, arguments, token, held=False):
        status, answer = request(
            "/api/mcp",
            {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}},
            token,
            "application/json, text/event-stream",
        )
        assert status == 200, f"{name}: {status} {answer}"
        if not answer.startswith("{"):
            answer = next(line[len("data: "):] for line in answer.splitlines() if line.startswith("data: "))
        result = json.loads(answer)["result"]
        if held:
            assert "a card in Torsel asks them first" in result["content"][0]["text"], f"{name}: {result}"
            return None
        assert not result.get("isError"), f"{name}: {result}"
        return result["structuredContent"]

    def sql(query):
        return app.succeed(f"sqlite3 {database} {shlex.quote(query)}").strip()

    start_all()
    web.wait_for_unit("site.service")
    web.wait_for_open_port(80, addr="11.0.0.2")
    app.wait_for_unit("torsel.service")
    app.wait_for_open_port(3000)
    app.wait_for_unit("multi-user.target")

    with subtest("the unit runs under the module's hardening"):
        shown = app.succeed("systemctl show torsel.service -p DynamicUser -p CapabilityBoundingSet")
        assert "DynamicUser=yes" in shown and "CapabilityBoundingSet=\n" in shown, shown

    with subtest("torsel-account and a sign-in write to the database"):
        app.succeed(f"torsel-account create {email}")
        phone = {"email": email, "client": "device", "label": "sandbox"}
        call("/api/auth/login-link", phone)
        logged = app.wait_until_succeeds("journalctl -u torsel.service | grep -o 'code: [0-9]*'")
        device = call("/api/auth/verify-code", phone | {"code": logged.split()[-1]}, expect=201)["token"]
        token = call("/api/auth/tokens", {"label": "sandbox"}, device, expect=201)["token"]

    with subtest("the first outbound download"):
        preview = call("/api/sources/preview", {"url": "http://site.example/films.csv"}, device)
        assert [column["name"] for column in preview["columns"]] == ["Title", "Year"], preview
        web.wait_until_succeeds("journalctl -u site.service | grep -q 'GET /films.csv'", timeout=10)

    with subtest("a table fills from a link, its key encrypted in the state directory"):
        made = call(
            "/api/sources",
            {
                "url": "http://site.example/films.csv",
                "auth": {"kind": "bearer"},
                "secret": "sandbox-key",
                "every": "day",
                "missing": "remove",
                "columns": preview["columns"],
            },
            device,
            expect=201,
        )
        assert made["outcome"]["ok"] and made["outcome"]["added"] == 1, made
        app.succeed("test -s /var/lib/torsel/secrets.key")

    with subtest("an image is ingested from a link"):
        tool("create_base", {"name": "Sandbox"}, token)
        fields = [{"name": "Title", "type": "text"}, {"name": "Poster", "type": "image"}]
        tool("create_table", {"base": "Sandbox", "name": "Films", "fields": fields}, token)
        rows = [{"Title": "Heat", "Poster": "http://site.example/poster.png"}]
        film = {"base": "Sandbox", "table": "Films", "rows": rows}
        tool("add_rows", film, token, held=True)
        approve_cards(device)
        tool("add_rows", film, token)
        web.wait_until_succeeds("journalctl -u site.service | grep -q 'GET /poster.png'", timeout=10)
        assert sql("select count(*) from blobs") == "1"

    with subtest("the fetch guard refuses loopback and the server's own address"):
        for url in ("http://127.0.0.1:3000/api/health", "http://11.0.0.1:3000/api/health"):
            status, answer = request("/api/sources/preview", {"url": url}, device)
            assert status == 422 and json.loads(answer)["problem"] == "address", f"{url}: {status} {answer}"
  '';
}
