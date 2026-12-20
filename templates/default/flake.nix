{
  inputs.telegram-agent.url = "path:/absolute/path/to/telegram-agent";
  outputs = { self, telegram-agent }: telegram-agent.lib.mkBot (import ./config.nix);
}
