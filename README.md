# claude-headless

Messages API-style SDK that wraps the [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) (`claude -p`). Zero dependencies. Use your existing Claude Pro/Team/Enterprise subscription or API key to call Claude programmatically from Node.js.

## Prerequisites

- Node.js >= 18
- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) installed and authenticated (`npm install -g @anthropic-ai/claude-code`)

## Install

```bash
npm install claude-headless
```

## Quick Start

```js
const { Claude } = require('claude-headless');

const client = new Claude();

const response = await client.messages.create({
  model: 'claude-sonnet-5-5',
  system: 'You are a helpful assistant.',
  messages: [{ role: 'user', content: 'Hello!' }],
});

console.log(response.content[0].text);
```

## API Reference

### `new Claude(options?)`

Creates a client instance. All options are optional and serve as defaults for every request.

| Option | Type | Default | Description |
|---|---|---|---|
| `model` | `string` | CLI default | Model ID (e.g. `'claude-sonnet-5-5'`, `'claude-haiku-5-5'`, `'claude-opus-4-6'`) |
| `cwd` | `string` | `process.cwd()` | Working directory for the CLI process |
| `claudePath` | `string` | `'claude'` | Path to the Claude CLI binary |
| `systemPrompt` | `string` | — | Default system prompt |
| `maxBudgetUsd` | `number` | — | Maximum dollar spend per request |
| `allowedTools` | `string \| string[]` | — | Tool allowlist (e.g. `['Bash(git *)', 'Read']`) |
| `bare` | `boolean` | `false` | Minimal mode: skip hooks, plugins, CLAUDE.md. Requires `ANTHROPIC_API_KEY` env var (OAuth won't work) |
| `minimal` | `boolean` | `false` | Skip user settings, plugins, user hooks, MCP servers not passed via `mcpConfig`, and slash commands. Works with OAuth (unlike `bare`) |
| `restricted` | `boolean` | `false` | Remove built-in tools (Bash, Read, Edit, etc.). Saves ~7.6k tokens of system prompt overhead. Use when you only need text responses, not agentic tool use |
| `skipPermissions` | `boolean` | `false` | Bypass all permission checks. Only use in sandboxed environments |
| `mcpConfig` | `string \| string[]` | — | MCP server config JSON files |
| `addDirs` | `string \| string[]` | — | Additional directories Claude can access |
| `autoAuth` | `boolean` | `false` | Auto-check auth expiry before each call; runs interactive login if expired |

---

### `client.messages.create(params)`

Send a message and get a complete response. Returns a `Promise<Response>`.

```js
const response = await client.messages.create({
  model: 'claude-sonnet-5-5',
  system: 'Reply concisely.',
  messages: [{ role: 'user', content: 'What is 2+2?' }],
});
```

#### Parameters

All parameters are optional and override constructor defaults.

| Param | Type | Description |
|---|---|---|
| `messages` | `Array<{role, content}>` | Message array. `role` is `'user'` or `'assistant'`. `content` is a string or array of content blocks (`[{type: 'text', text: '...'}]`) |
| `prompt` | `string` | Alternative to `messages`: a raw prompt string |
| `model` | `string` | Model override for this request |
| `system` | `string` | System prompt (alias: `system_prompt`) |
| `session_id` | `string` | Resume a previous conversation by session ID (from a prior response's `session_id`). When set, only the last user message in `messages` is sent |
| `json_schema` | `object \| string` | JSON Schema for structured output. The response text will be valid JSON matching this schema |
| `max_budget_usd` | `number` | Max spend for this request |
| `allowed_tools` | `string \| string[]` | Tool allowlist override |
| `append_system_prompt` | `string` | Text appended to the system prompt |
| `mcp_config` | `string \| string[]` | MCP config override |
| `add_dirs` | `string \| string[]` | Additional directories override |
| `bare` | `boolean` | Override bare mode |
| `minimal` | `boolean` | Override minimal mode |
| `restricted` | `boolean` | Override restricted mode |
| `skip_permissions` | `boolean` | Override permission skipping |

#### Response Object

```js
{
  id: 'session-uuid',           // Session ID (use for multi-turn)
  type: 'message',
  role: 'assistant',
  content: [{ type: 'text', text: '4' }],
  model: 'claude-sonnet-5-5',   // Model that handled the request
  stop_reason: 'end_turn',      // 'end_turn' | 'stop_sequence' | etc.
  usage: {
    input_tokens: 15,
    output_tokens: 5,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  },
  session_id: 'session-uuid',   // Same as id; pass to session_id for follow-ups
  cost_usd: 0.003,              // Total cost of this request
  duration_ms: 1500,            // Wall-clock time
  num_turns: 1,                 // Number of agentic turns taken
}
```

---

### `client.messages.stream(params)`

Stream a response. Returns a `MessageStream` (async iterable). Takes the same parameters as `create()`.

```js
// Iterate raw events
for await (const event of client.messages.stream({ messages: [{ role: 'user', content: 'Hello' }] })) {
  if (event.type === 'assistant') {
    console.log(event.message.content[0].text);
  }
}
```

#### `stream.text()`

Collect the stream and return just the text.

```js
const text = await client.messages.stream({
  messages: [{ role: 'user', content: 'Hello' }],
}).text();
```

#### `stream.finalMessage()`

Collect the stream and return the full response object (same shape as `create()`).

```js
const response = await client.messages.stream({
  messages: [{ role: 'user', content: 'Hello' }],
}).finalMessage();
```

#### Stream Event Types

The async iterator yields raw CLI events. Key types:

| `event.type` | Description |
|---|---|
| `'system'` | Init, hook, and lifecycle events. `event.subtype` distinguishes them (`'init'`, `'hook_started'`, `'hook_response'`) |
| `'assistant'` | Assistant message. Text is at `event.message.content[0].text` |
| `'result'` | Final result with metadata (`event.result`, `event.usage`, `event.session_id`, etc.) |

---

### Multi-Turn Conversations

Use `session_id` from a response to continue the conversation. The CLI preserves full context across calls.

```js
const res1 = await client.messages.create({
  messages: [{ role: 'user', content: 'My name is Alice.' }],
});

const res2 = await client.messages.create({
  messages: [{ role: 'user', content: 'What is my name?' }],
  session_id: res1.session_id,
});
// res2.content[0].text → "Alice"
```

When `session_id` is set, only the last user message in the `messages` array is sent (the CLI already has the conversation history).

---

### Structured Output

Pass a JSON Schema to constrain the response format.

```js
const response = await client.messages.create({
  messages: [{ role: 'user', content: 'Give me a color' }],
  json_schema: {
    type: 'object',
    properties: {
      color: { type: 'string' },
      hex: { type: 'string' },
    },
    required: ['color', 'hex'],
  },
});

const data = JSON.parse(response.content[0].text);
// { color: 'blue', hex: '#0000FF' }
```

---

### Authentication

The SDK uses whatever auth the Claude CLI has. OAuth tokens last ~30 days.

#### `client.auth.status()`

Returns the full auth status object from the CLI. No API call.

```js
const status = await client.auth.status();
// {
//   loggedIn: true,
//   authMethod: 'claude.ai',
//   loginExpiresAt: '2026-12-31T01:01:08.191Z',
//   email: '...',
//   subscriptionType: 'pro',
//   ...
// }
```

#### `client.auth.expiresAt()`

Returns token expiry as a `Date`, or `null` if not logged in.

```js
const exp = await client.auth.expiresAt();
```

#### `client.auth.isExpired()`

Returns `true` if the token is expired or missing.

```js
if (await client.auth.isExpired()) {
  // need to re-authenticate
}
```

#### `client.auth.login()`

Runs `claude auth login` interactively (inherits stdio, opens browser). Use when a terminal is available.

```js
await client.auth.login();
```

#### `client.auth.ensure()`

Checks expiry and runs interactive `login()` only if expired.

```js
await client.auth.ensure();
```

#### `client.auth.loginHeadless()`

For servers and headless environments. Captures the OAuth URL so you can send it to a user (e.g. via API response, Slack, SMS) and they can authenticate from any browser (including a phone).

```js
const session = client.auth.loginHeadless();

// Get the OAuth URL (resolves when the CLI prints it)
const url = await session.getUrl();
console.log('Open this URL to authenticate:', url);
// → https://claude.ai/oauth/authorize?z-...

// When the user completes auth and gets a code, send it back:
session.sendCode('the-code-from-browser');

// Wait for login to finish
await session.done;
```

Returns an object with:

| Property | Type | Description |
|---|---|---|
| `getUrl()` | `Promise<string>` | Resolves with the OAuth URL |
| `sendCode(code)` | `function` | Writes the auth code to the CLI's stdin |
| `cancel()` | `function` | Kills the login process |
| `done` | `Promise<void>` | Resolves when login completes |

**Server example:**

```js
// Express endpoint that starts auth
app.post('/auth/start', async (req, res) => {
  const session = client.auth.loginHeadless();
  const url = await session.getUrl();
  pendingSessions.set(req.sessionId, session);
  res.json({ url });
});

// Endpoint that receives the code
app.post('/auth/callback', async (req, res) => {
  const session = pendingSessions.get(req.sessionId);
  session.sendCode(req.body.code);
  await session.done;
  res.json({ ok: true });
});
```

---

### Usage Limits

#### `client.usage()`

Returns your subscription's session (5-hour) and weekly usage. Runs the CLI's `/usage` command locally: no model call, no cost.

```js
const usage = await client.usage();
// {
//   session: { percent: 89, resets: 'Dec 9, 12:50pm (Europe/Vilnius)' },
//   week:    { percent: 56, resets: 'Dec 14, 2pm (Europe/Vilnius)' },
//   text: '...full /usage output...'
// }

if (usage.session.percent > 90) {
  // back off until usage.session.resets
}
```

`session` or `week` is `null` if the CLI output doesn't contain that line (e.g. when using an API key instead of a subscription). `resets` is the CLI's human-readable string, not a parsed date.

During streaming, the CLI also emits `rate_limit_event` events with machine-readable utilization (0–1) and Unix reset timestamps:

```js
for await (const event of client.messages.stream({ messages })) {
  if (event.type === 'rate_limit_event') {
    const { five_hour, seven_day } = event.rate_limit_info.unifiedWindows;
    console.log(five_hour.utilization, new Date(five_hour.resetsAt * 1000));
  }
}
```

---

### Error Handling

```js
const { Claude, ClaudeError } = require('claude-headless');

try {
  const response = await client.messages.create({
    messages: [{ role: 'user', content: 'Hello' }],
  });
} catch (err) {
  if (err instanceof ClaudeError) {
    // CLI returned an error response (is_error: true)
    console.log(err.message);  // Human-readable error
    console.log(err.raw);      // Full CLI response object
  } else {
    // Process error (CLI not found, crashed, etc.)
    console.log(err.exitCode); // Process exit code
    console.log(err.stderr);   // stderr output
  }
}
```

---

### Exports

```js
const { Claude, ClaudeError, MessageStream, Auth } = require('claude-headless');

// or default export
const Claude = require('claude-headless').default;
```

## Examples

### Agent with tool access

```js
const client = new Claude({
  allowedTools: ['Bash(git *)', 'Read', 'Edit', 'Write'],
  skipPermissions: true,  // only in sandboxed environments!
});

const response = await client.messages.create({
  system: 'You are a code assistant. Use tools to help the user.',
  messages: [{ role: 'user', content: 'List the files in the current directory' }],
});
```

### Budget-limited request

```js
const response = await client.messages.create({
  messages: [{ role: 'user', content: 'Refactor this codebase' }],
  max_budget_usd: 0.50,
});
console.log('Actual cost:', response.cost_usd);
```

### With MCP servers

```js
const client = new Claude({
  mcpConfig: './mcp-servers.json',
});
```

### Pre-auth check with buffer

```js
const exp = await client.auth.expiresAt();
const twoDays = 2 * 24 * 60 * 60 * 1000;
if (!exp || exp.getTime() - Date.now() < twoDays) {
  const session = client.auth.loginHeadless();
  const url = await session.getUrl();
  // send URL to admin...
}
```

## How It Works

This package spawns `claude -p --output-format json` (or `stream-json --verbose` for streaming) as a child process. It maps Messages API-style parameters to CLI flags, parses the JSON response, and returns it in a shape similar to the [Anthropic Messages API](https://docs.anthropic.com/en/docs/api-reference/messages).

No API key is needed if you're authenticated via `claude auth login` (OAuth, the default). The `bare` mode requires an `ANTHROPIC_API_KEY` environment variable instead.

## System Prompt Overhead

The Claude Code CLI includes its own system prompt (~23k tokens) on every call. This is the cost of wrapping the CLI rather than calling the API directly.

| Mode | System prompt tokens |
|---|---|
| Default | ~22,850 |
| `restricted: true` (no tools) | ~15,200 |

If you only need text responses (no file editing, bash, etc.), set `restricted: true` to save ~7.6k tokens. If you need minimal overhead, use the [Anthropic SDK](https://www.npmjs.com/package/@anthropic-ai/sdk) directly instead — it sends only what you give it.

## Limitations

- **No image content blocks**: Only text content is supported in messages.
- **Stream events**: Raw CLI format, not Messages API SSE events.
- **`bare` mode auth**: Skips OAuth; requires `ANTHROPIC_API_KEY` env var.
- **`loginHeadless()` URL parsing**: Relies on the CLI printing `https://claude.ai/oauth/authorize...` to stdout. If the CLI changes this format, URL capture will break.

## License

ISC
