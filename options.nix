lib: args:
let
  inherit (lib) types;
  opt = type: default: lib.mkOption { inherit type default; };
  required = type: lib.mkOption { inherit type; };
  section = options: opt (types.submodule { inherit options; }) {};
  text = types.nonEmptyStr;
  secret = types.addCheck types.str (s: lib.hasPrefix "/" s && !lib.hasPrefix "/nix/store/" s && !builtins.hasContext s);
  options = {
    system = required text;
    name = opt text "telegram-agent";
    telegram = section {
      tokenFile = required secret;
      allowedUsers = required (types.addCheck (types.listOf types.ints.positive)
        (ids: ids != [] && ids == lib.unique ids));
      groups = section {
        enable = opt types.bool false;
        requireAllMembersAllowed = opt types.bool true;
        minimumAllowedMembers = opt (types.ints.between 2 1000000) 2;
        mentionOnly = opt types.bool true;
      };
    };
    llm = section {
      provider = opt (types.enum [ "openai-compatible" "openai" ]) "openai-compatible";
      model = required text;
      baseUrl = required text;
      apiKeyFile = opt (types.nullOr secret) null;
      temperature = opt (types.nullOr types.number) null;
      maxTokens = opt (types.nullOr types.ints.positive) null;
    };
    context = section { maxMessages = opt types.ints.unsigned 20; };
    instructions = section {
      system = opt (types.nullOr types.path) null;
      agents = opt (types.nullOr types.path) null;
    };
    tools = opt (types.listOf types.path) [];
    mcpServers = opt (types.attrsOf (types.submodule {
      options = {
        command = opt (types.nullOr text) null;
        args = opt (types.listOf types.str) [];
        url = opt (types.nullOr text) null;
        allowedTools = required (types.nonEmptyListOf text);
      };
    })) {};
  };
in (lib.evalModules { modules = [ { inherit options; config = args; } ]; }).config
