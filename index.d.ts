export interface ClaudeOptions {
  /** Model ID, e.g. `'claude-sonnet-5-5'`. Defaults to the CLI's default model. */
  model?: string;
  /** Working directory for the CLI process. Default: `process.cwd()`. */
  cwd?: string;
  /** Path to the Claude CLI binary. Default: `'claude'`. */
  claudePath?: string;
  /** Default system prompt. */
  systemPrompt?: string;
  /** Maximum dollar spend per request. */
  maxBudgetUsd?: number;
  /** Tool allowlist, e.g. `['Bash(git *)', 'Read']`. */
  allowedTools?: string | string[];
  /** Minimal mode: skip hooks, plugins, CLAUDE.md. Requires `ANTHROPIC_API_KEY` (OAuth won't work). */
  bare?: boolean;
  /** Skip user settings, plugins, user hooks, non-`mcpConfig` MCP servers and slash commands. Works with OAuth. */
  minimal?: boolean;
  /** Remove built-in tools (Bash, Read, Edit, etc.). Saves ~7.6k tokens of system prompt. */
  restricted?: boolean;
  /** Bypass all permission checks. Only use in sandboxed environments. */
  skipPermissions?: boolean;
  /** MCP server config JSON files. */
  mcpConfig?: string | string[];
  /** Additional directories Claude can access. */
  addDirs?: string | string[];
  /** Check auth expiry before each call; runs interactive login if expired. */
  autoAuth?: boolean;
}

export interface TextBlock {
  type: 'text';
  text: string;
}

export interface MessageParam {
  role: 'user' | 'assistant';
  /** A string or an array of content blocks. */
  content: string | TextBlock[];
}

/** All fields are optional and override the client's constructor defaults. */
export interface MessageCreateParams {
  /** Message array. */
  messages?: MessageParam[];
  /** Alternative to `messages`: a raw prompt string. */
  prompt?: string;
  /** Model override for this request. */
  model?: string;
  /** System prompt. */
  system?: string;
  /** Alias of `system`. */
  system_prompt?: string;
  /** Resume a previous conversation (from a prior response's `session_id`). Only the last user message is sent. */
  session_id?: string;
  /** JSON Schema for structured output. The response text will be valid JSON matching it. */
  json_schema?: object | string;
  /** Max spend for this request. */
  max_budget_usd?: number;
  /** Tool allowlist override. */
  allowed_tools?: string | string[];
  /** Text appended to the system prompt. */
  append_system_prompt?: string;
  /** MCP config override. */
  mcp_config?: string | string[];
  /** Additional directories override. */
  add_dirs?: string | string[];
  /** Override bare mode. */
  bare?: boolean;
  /** Override minimal mode. */
  minimal?: boolean;
  /** Override restricted mode. */
  restricted?: boolean;
  /** Override permission skipping. */
  skip_permissions?: boolean;
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
}

export interface Message {
  /** Session ID (same as `session_id`). */
  id: string | null;
  type: 'message';
  role: 'assistant';
  content: TextBlock[];
  /** Model that handled the request. */
  model: string | null;
  stop_reason: string;
  usage: Usage;
  /** Pass to `session_id` on the next request to continue the conversation. */
  session_id: string | null;
  /** Total cost of this request in USD. */
  cost_usd: number;
  /** Wall-clock time in milliseconds. */
  duration_ms: number;
  /** Number of agentic turns taken. */
  num_turns: number;
}

/** A raw CLI stream event. Key types: `'system'`, `'assistant'`, `'result'`, `'rate_limit_event'`. */
export interface StreamEvent {
  type: string;
  [key: string]: any;
}

export interface UsageWindow {
  /** Percent used, 0–100. */
  percent: number;
  /** The CLI's human-readable reset time, not a parsed date. */
  resets: string;
}

export interface UsageInfo {
  /** 5-hour session window, or `null` if not reported (e.g. API key auth). */
  session: UsageWindow | null;
  /** Weekly window, or `null` if not reported. */
  week: UsageWindow | null;
  /** Full `/usage` output. */
  text: string;
}

export interface HeadlessLogin {
  /** Resolves with the OAuth URL to open in a browser. */
  getUrl(): Promise<string>;
  /** Send the code shown after authorizing. */
  sendCode(code: string): void;
  /** Kill the login process. */
  cancel(): void;
  /** Resolves when login completes. */
  done: Promise<void>;
}

export class Auth {
  constructor(client: Claude);
  /** Output of `claude auth status`, parsed as JSON. */
  status(): Promise<{ loginExpiresAt?: string; [key: string]: any }>;
  /** When the login expires, or `null` if unknown. */
  expiresAt(): Promise<Date | null>;
  /** `true` if the login has expired or its expiry is unknown. */
  isExpired(): Promise<boolean>;
  /** Run interactive `claude auth login` in this terminal. */
  login(): Promise<void>;
  /** Start a login for servers without a terminal: get the URL, then send back the code. */
  loginHeadless(): HeadlessLogin;
  /** Log in only if expired. */
  ensure(): Promise<void>;
}

export class MessageStream implements AsyncIterable<StreamEvent> {
  /** Yields raw CLI events. A stream can be consumed once. */
  [Symbol.asyncIterator](): AsyncIterator<StreamEvent>;
  /** Collect the stream and return the full response (same shape as `create()`). */
  finalMessage(): Promise<Message | null>;
  /** Collect the stream and return just the text. */
  text(): Promise<string>;
}

export interface Messages {
  /** Send a message and get the complete response. */
  create(params?: MessageCreateParams): Promise<Message>;
  /** Stream a response. Iterate it for raw events, or call `.text()` / `.finalMessage()`. */
  stream(params?: MessageCreateParams): MessageStream;
}

/** Thrown when the CLI returns an error response (`is_error: true`). */
export class ClaudeError extends Error {
  constructor(message: string, raw: any);
  name: 'ClaudeError';
  /** Full CLI response object. */
  raw: any;
}

/** Messages API-style client for the Claude Code CLI (`claude -p`). */
export class Claude {
  constructor(options?: ClaudeOptions);
  model?: string;
  cwd: string;
  claudePath: string;
  maxBudgetUsd?: number;
  systemPrompt?: string;
  allowedTools?: string | string[];
  bare: boolean;
  minimal: boolean;
  restricted: boolean;
  skipPermissions: boolean;
  mcpConfig?: string | string[];
  addDirs?: string | string[];
  autoAuth: boolean;
  auth: Auth;
  messages: Messages;
  /** Subscription session (5-hour) and weekly usage, from the CLI's `/usage`. No model call, no cost. */
  usage(): Promise<UsageInfo>;
}

export default Claude;
