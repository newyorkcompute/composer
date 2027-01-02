/** The group that Composer's tools are in, so that Codex calls them directly and not from a script. */
export const TOOL_NAMESPACE = "composer";

const FEATURES_OFF = [
  "browser_use",
  "browser_use_external",
  "computer_use",
  "goals",
  "hooks",
  "image_generation",
  "in_app_browser",
  "memories",
  "model_catalog_lookup",
  "plugins",
  "remote_plugin",
  "shell_snapshot",
  "shell_tool",
  "skill_mcp_dependency_install",
  "sleep_tool",
  "tool_suggest",
  "unified_exec",
  "view_image",
  "workspace_dependencies",
];

/**
 * Turns the coding agent into a plain chat. In a folder of its own, Codex also leaves out the user's
 * instructions, MCP servers and plugins, which have no business in a song. The one app left makes sounds.
 */
export const CODEX_CONFIG = `# Written by Composer each time it starts Codex.
cli_auth_credentials_store = "file"
web_search = "disabled"
project_doc_max_bytes = 0
check_for_update_on_startup = false
include_apps_instructions = false
include_collaboration_mode_instructions = false
include_environment_context = false
include_permissions_instructions = false

[history]
persistence = "none"

[analytics]
enabled = false

[agents]
enabled = false

[skills]
include_instructions = false

[skills.bundled]
enabled = false

[tools]
experimental_request_user_input = { enabled = false }

[apps._default]
enabled = false

[apps.connector_openai_audiogen]
enabled = true

[features.code_mode]
direct_only_tool_namespaces = ["${TOOL_NAMESPACE}"]

[features]
${FEATURES_OFF.map((name) => `${name} = false`).join("\n")}
`;
