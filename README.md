# Telegram Pi agent

A Nix template for text bots using grammY long polling and Pi Agent Core. No webhook, public port, environment configuration or Pi CLI login required.

## Prepare the framework

Run these commands in the framework checkout with Nix flakes enabled. Generate the npm lock once if missing, then keep it under version control. In Git checkouts stage new source files and lockfiles before running Nix so the flake can see them.

```sh
nix run .#lock
git add package-lock.json
nix flake check
nix build
```

## Create a bot

1. Send /newbot to [BotFather](https://t.me/BotFather), choose a display name and username, and save the token in a file readable only by the bot account (mode 0600). Keep it outside both repositories. Never paste tokens into Nix, Markdown, or command arguments.
2. From an empty directory run `nix flake init -t path:/absolute/path/to/telegram-agent`. Replace the framework path in the generated flake.nix with that same absolute path or a published Git flake URL. The starter imports config.nix as the argument to mkBot. You can inline this attribute set directly in flake.nix.
3. Set system and telegram.tokenFile in config.nix. Use a quoted absolute string like "/home/me/.secrets/bot-token". Nix paths and builtins.readFile can expose credentials in the store.
4. Run `nix run . -- --ids` and privately message the bot from each intended account. This setup mode prints numeric IDs locally without replying or invoking Pi. Verify each ID with its owner. Stop with Ctrl+C and replace **both** sample IDs in telegram.allowedUsers. Only run one poller per token.
5. The starter expects a local streaming Chat Completions service. Set `llm.model` and `llm.baseUrl` (including `/v1`) or follow [Connect the bot to OpenAI](#connect-the-bot-to-openai). Use HTTPS for remote services.
6. Edit SYSTEM.md and AGENTS.md. They are joined in that order as instructions. Remove either setting to omit the file. They cannot grant tools or change authorization.
7. Run `nix flake check` then `nix run` from the bot directory. Send /start or a question. Restart after changes. Update the framework input with `nix flake update telegram-agent`.

## Connect the bot to OpenAI

The Telegram bot embeds Pi Agent Core. It reads an OpenAI **API key** from a file at startup. A ChatGPT subscription or an existing Pi CLI login does not supply this key. [OpenAI API billing is separate from ChatGPT](https://help.openai.com/en/articles/8156019).

1. Sign in to the [OpenAI API platform](https://platform.openai.com/api-keys), select the project you want to use, check its [billing settings](https://platform.openai.com/settings/organization/billing/overview), and create a secret key for the bot.
2. As the account that runs the bot, run this block in **zsh**. Paste the key at the hidden prompt and press Enter. The key stays out of shell history and environment variables.

```zsh
(
  umask 077
  mkdir -p ~/.config/telegram-agent || exit 1
  read -rs 'bot_key?OpenAI API key: ' || exit 1
  print
  [[ -n "$bot_key" ]] || exit 1
  print -r -- "$bot_key" > ~/.config/telegram-agent/openai.key
  print -r -- "$HOME/.config/telegram-agent/openai.key"
)
```

3. In the generated bot's `config.nix`, replace the existing `llm` block with the following. Use the absolute path printed above for `apiKeyFile`. Keep the quotes. Never put the key itself in Nix or point this option at Pi's `auth.json`.

```nix
llm = {
  provider = "openai";
  model = "gpt-5.4-mini";
  baseUrl = "https://api.openai.com/v1";
  apiKeyFile = "/home/yossefk/.config/telegram-agent/openai.key";
};
```

4. From the generated bot directory, run `nix flake check` and then `nix run`. The check skips credentials and network calls. To verify inference, send the bot a normal private message such as “Reply with OK” from an allowed account. The bot handles `/start` locally. If only commands work, check API billing, key permissions, and [model access](https://developers.openai.com/api/docs/models/gpt-5.4-mini). Restart after changing the key.

### Sign in to Pi CLI separately

For interactive use, run `pi`, enter `/login`, and select the OpenAI provider. If your Pi installation offers OpenAI Codex with ChatGPT sign-in, select it and follow the browser prompts. Use `/model` to select a model. This configures the CLI only. The Telegram bot does not implement ChatGPT OAuth.

## Conversations and groups

Each question starts a fresh agent. context.maxMessages defaults to 20 previous individual messages plus the current prompt. Set it to 0 for independent requests. Only successful prompts and final replies enter the in-memory buffer. /reset clears the current DM or shared group topic. Restarting clears all buffers. /help shows usage.

Set telegram.groups.enable = true and add the bot as an administrator with minimal rights. By default send /ask question, mention the bot, or reply to it. Set telegram.groups.mentionOnly = false for all ordinary authorized text. Admin bots can receive unrelated messages too. Only addressed messages enter context by default.

At least two allowed humans must be present (minimumAllowedMembers). In strict mode the bot checks each allowed ID and compares active members plus itself with Telegram's total, before inference and each outgoing message. Unknown members, other bots or failed checks silence the group. Setting requireAllMembersAllowed = false permits outsiders to read answers, although they cannot command the bot. Membership changes clear shared history. Telegram does not provide atomic verification and delivery. New members may also see past replies. Use private groups with restricted invites and history.

Telegram bot chats lack end-to-end encryption. Telegram and the configured model endpoint can access message text. The application does not persist chat logs.

## Extensions

The starter has no tools. For a local tool copy examples/clock.ts into the bot directory and set `tools = [ ./clock.ts ];`. Use standalone Node 24 erasable TypeScript with a default Pi AgentTool export. Each file is copied separately. Enabled code runs with the bot account's privileges, including access to its credentials. Use trusted code only.

For MCP configure either an absolute executable or Streamable HTTP endpoint. For example, inside the mkBot argument replace the empty mcpServers with one of these entries adjusted for your service.

```nix
mcpServers = {
  docs = {
    url = "http://127.0.0.1:8081/mcp";
    allowedTools = [ "search" ];
  };
  local = {
    command = "/opt/my-server/bin/server";
    args = [ "--stdio" ];
    allowedTools = [ "lookup" ];
  };
};
```

Only listed tools are exposed, named for example docs__search. Servers connect at startup and may retain their own state. All allowed users share enabled capabilities. Keep credentials out of URLs and arguments. Configuration checks import local tools but skip MCP connections and secret reads.

For framework development use `nix develop -c npm test`. Nix links the locked dependencies automatically. Tests use simulated Telegram, model and MCP responses.
