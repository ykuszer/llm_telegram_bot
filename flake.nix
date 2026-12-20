{
  description = "Private Telegram bots with Pi";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  outputs = { self, nixpkgs }:
    let
      each = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" "x86_64-darwin" ];
      locked = builtins.pathExists ./package-lock.json;
      dependencies = pkgs:
        if !locked then throw "Generate package-lock.json with nix run .#lock and stage it in Git"
        else pkgs.importNpmLock.buildNodeModules { npmRoot = ./.; nodejs = pkgs.nodejs_24; };
      build = system: config:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          node = pkgs.nodejs_24;
          deps = dependencies pkgs;
          custom = if config == null then [] else config.tools;
          files = nixpkgs.lib.imap0 (i: _: "./custom-${toString i}.ts") custom;
          settings = if config == null then null else pkgs.writeText "bot.json"
            (builtins.toJSON (config // { tools = files; }));
        in pkgs.runCommand "telegram-agent" { meta.mainProgram = "telegram-agent"; } ''
          mkdir -p $out/bin $out/lib
          cp -r ${./src}/* $out/lib/
          cp ${./package.json} $out/lib/
          ln -s ${deps}/node_modules $out/lib/node_modules
          ${builtins.concatStringsSep "" (nixpkgs.lib.imap0 (i: path: "cp ${path} $out/lib/custom-${toString i}.ts\n") custom
            )}
          cat >$out/bin/telegram-agent <<SCRIPT
          #!${pkgs.runtimeShell}
          exec ${node}/bin/node $out/lib/main.ts ${if settings == null then "" else settings} "\$@"
          SCRIPT
          chmod +x $out/bin/telegram-agent
        '';
    in {
      lib.mkBot = args:
        let
          config = import ./options.nix nixpkgs.lib args;
          system = args.system;
          bot = build system config;
        in {
          packages.${system}.default = bot;
          checks.${system}.config = nixpkgs.legacyPackages.${system}.runCommand "check-config" {} ''
            ${bot}/bin/telegram-agent --check
            touch $out
          '';
        };
      templates.default = { path = ./templates/default; description = "Private Telegram bot"; };
      packages = each (system: let pkgs = nixpkgs.legacyPackages.${system}; in {
        default = build system null;
        lock = pkgs.writeShellApplication {
          name = "lock";
          runtimeInputs = [ pkgs.nodejs_24 ];
          text = ''
            npm install --package-lock-only --ignore-scripts --no-audit --no-fund
          '';
        };
      });
      devShells = each (system: let pkgs = nixpkgs.legacyPackages.${system}; in {
        default = pkgs.mkShell ({
          packages = [ pkgs.nodejs_24 ];
        } // pkgs.lib.optionalAttrs locked {
          npmDeps = dependencies pkgs;
          nativeBuildInputs = [ pkgs.importNpmLock.hooks.linkNodeModulesHook ];
        });
      });
      checks = each (system: let pkgs = nixpkgs.legacyPackages.${system}; in {
        tests = pkgs.runCommand "bot-tests" {} ''
          cp -r ${self.packages.${system}.default}/lib src
          cp -r ${./tests} tests
          cp -r ${./examples} examples
          ln -s "$PWD/src/node_modules" node_modules
          ${pkgs.nodejs_24}/bin/node tests/bot.ts
          touch $out
        '';
        starter = (self.lib.mkBot (import ./templates/default/config.nix // { inherit system; })).checks.${system}.config;
      });
    };
}
