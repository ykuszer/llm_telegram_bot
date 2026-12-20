{
  system = "x86_64-linux";
  telegram = {
    tokenFile = "/run/secrets/telegram-token";
    allowedUsers = [ 123456789 987654321 ]; # Replace before starting!
    groups.enable = false;
  };
  llm = {
    model = "qwen3";
    baseUrl = "http://127.0.0.1:8080/v1";
    apiKeyFile = null;
  };
  context.maxMessages = 20;
  instructions = { system = ./SYSTEM.md; agents = ./AGENTS.md; };
  tools = [];
  mcpServers = {};
}
