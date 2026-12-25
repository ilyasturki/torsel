{
  description = "Torsel, data as tables and interfaces as views, packaged as a NixOS service";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs =
    { self, nixpkgs, ... }:
    let
      pkgs = nixpkgs.legacyPackages.x86_64-linux;
    in
    {
      packages.x86_64-linux = rec {
        torsel = pkgs.callPackage ./nix/package.nix {
          revision = self.shortRev or self.dirtyShortRev or null;
        };
        default = torsel;
      };

      nixosModules = rec {
        torsel = import ./nix/module.nix { inherit self; };
        default = torsel;
      };

      checks.x86_64-linux = {
        sandbox = pkgs.testers.runNixOSTest (import ./nix/sandbox-test.nix { inherit self; });

        # Nothing else evaluates the module: a typo in it would first show on the host.
        module =
          let
            unit =
              (nixpkgs.lib.nixosSystem {
                system = "x86_64-linux";
                modules = [
                  self.nixosModules.default
                  {
                    services.torsel = {
                      enable = true;
                      origin = "https://torsel.example.com";
                      publicSignup = true;
                      emailFrom = "no-reply@example.com";
                      aiUnlimited = [ "you@example.com" ];
                      environmentFile = "/run/secrets/torsel.env";
                    };
                  }
                ];
              }).config.systemd.services.torsel;
          in
          pkgs.writeText "torsel-unit.json" (
            builtins.toJSON {
              inherit (unit) serviceConfig;
              environment = removeAttrs unit.environment [ "PATH" ];
            }
          );
      };
    };
}
