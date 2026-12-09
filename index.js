'use strict';

const { spawn, execFile } = require('child_process');

class Auth {
  constructor(client) { this._client = client; }

  status() {
    return new Promise((resolve, reject) => {
      execFile(this._client.claudePath, ['auth', 'status'], (err, stdout) => {
        if (err) return reject(err);
        try { resolve(JSON.parse(stdout)); }
        catch { reject(new Error('Failed to parse auth status')); }
      });
    });
  }

  async expiresAt() {
    const s = await this.status();
    return s.loginExpiresAt ? new Date(s.loginExpiresAt) : null;
  }

  async isExpired() {
    const exp = await this.expiresAt();
    return !exp || exp <= new Date();
  }

  login() {
    return new Promise((resolve, reject) => {
      const child = spawn(this._client.claudePath, ['auth', 'login'], {
        stdio: 'inherit',
      });
      child.on('error', reject);
      child.on('close', code => {
        if (code !== 0) return reject(new Error(`claude auth login exited with code ${code}`));
        resolve();
      });
    });
  }

  loginHeadless() {
    const child = spawn(this._client.claudePath, ['auth', 'login'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    let url = null;
    let urlResolve = null;
    const urlPromise = new Promise(r => { urlResolve = r; });

    child.stdout.on('data', d => {
      output += d.toString();
      if (!url) {
        const match = output.match(/(https:\/\/claude\.ai\/oauth\/authorize\S+)/);
        if (match) { url = match[1]; urlResolve(url); }
      }
    });

    const done = new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', code => {
        if (code !== 0) return reject(new Error(`claude auth login exited with code ${code}`));
        resolve();
      });
    });

    return {
      getUrl: () => urlPromise,
      sendCode: (code) => { child.stdin.write(code + '\n'); child.stdin.end(); },
      cancel: () => child.kill(),
      done,
    };
  }

  async ensure() {
    if (await this.isExpired()) await this.login();
  }
}

class Messages {
  constructor(client) { this._client = client; }

  async create(params = {}) {
    if (this._client.autoAuth) await this._client.auth.ensure();
    const { args, prompt } = this._client._buildCommand(params);
    args.push('--output-format', 'json');
    const raw = await this._client._exec(args, prompt);
    if (raw.is_error) {
      const err = new ClaudeError(raw.result || 'Unknown error', raw);
      throw err;
    }
    return formatResponse(raw);
  }

  stream(params = {}) {
    const { args, prompt } = this._client._buildCommand(params);
    args.push('--output-format', 'stream-json', '--verbose');
    const stream = new MessageStream(this._client, args, prompt);
    if (this._client.autoAuth) stream._needsAuth = true;
    return stream;
  }
}

class MessageStream {
  constructor(client, args, prompt) {
    this._client = client;
    this._args = args;
    this._prompt = prompt;
    this._result = null;
    this._consumed = false;
  }

  async *[Symbol.asyncIterator]() {
    if (this._consumed) throw new Error('Stream already consumed');
    this._consumed = true;
    if (this._needsAuth) await this._client.auth.ensure();
    for await (const event of this._client._streamLines(this._args, this._prompt)) {
      if (event.type === 'result') this._result = formatResponse(event);
      yield event;
    }
  }

  async finalMessage() {
    if (this._result) return this._result;
    // eslint-disable-next-line no-unused-vars
    for await (const _ of this) { /* drain */ }
    return this._result;
  }

  async text() {
    const msg = await this.finalMessage();
    return msg?.content?.[0]?.text || '';
  }
}

class ClaudeError extends Error {
  constructor(message, raw) {
    super(message);
    this.name = 'ClaudeError';
    this.raw = raw;
  }
}

class Claude {
  constructor(options = {}) {
    this.model = options.model;
    this.cwd = options.cwd || process.cwd();
    this.claudePath = options.claudePath || 'claude';
    this.maxBudgetUsd = options.maxBudgetUsd;
    this.systemPrompt = options.systemPrompt;
    this.allowedTools = options.allowedTools;
    this.bare = options.bare || false;
    this.minimal = options.minimal || false;
    this.restricted = options.restricted || false;
    this.skipPermissions = options.skipPermissions || false;
    this.mcpConfig = options.mcpConfig;
    this.addDirs = options.addDirs;
    this.autoAuth = options.autoAuth || false;
    this.auth = new Auth(this);
    this.messages = new Messages(this);
  }

  // shortcut: parses the human-readable /usage text, update if the CLI changes its wording
  async usage() {
    const raw = await this._exec(['-p', '--output-format', 'json'], '/usage');
    const text = raw.result || '';
    const pick = re => {
      const m = text.match(re);
      return m ? { percent: Number(m[1]), resets: m[2].trim() } : null;
    };
    return {
      session: pick(/Current session: (\d+)% used · resets (.+)/),
      week: pick(/Current week \(all models\): (\d+)% used · resets (.+)/),
      text,
    };
  }

  _buildCommand(params) {
    const args = ['-p'];

    const model = params.model || this.model;
    if (model) args.push('--model', model);

    const system = params.system || params.system_prompt || this.systemPrompt;
    if (system) args.push('--system-prompt', system);

    const budget = params.max_budget_usd ?? this.maxBudgetUsd;
    if (budget != null) args.push('--max-budget-usd', String(budget));

    if (params.session_id) args.push('--resume', params.session_id);

    if (params.json_schema) {
      args.push('--json-schema', typeof params.json_schema === 'string'
        ? params.json_schema : JSON.stringify(params.json_schema));
    }

    const tools = params.allowed_tools || this.allowedTools;
    if (tools) args.push('--allowedTools', ...[].concat(tools));

    if (params.append_system_prompt) {
      args.push('--append-system-prompt', params.append_system_prompt);
    }

    if (params.bare ?? this.bare) args.push('--bare');
    // skips user settings (where plugins are enabled) but keeps OAuth, unlike --bare
    if (params.minimal ?? this.minimal) {
      args.push('--setting-sources', 'project', '--strict-mcp-config', '--disable-slash-commands');
    }
    if (params.restricted ?? this.restricted) args.push('--restricted');
    if (params.skip_permissions ?? this.skipPermissions) {
      args.push('--dangerously-skip-permissions');
    }

    const mcp = params.mcp_config || this.mcpConfig;
    if (mcp) args.push('--mcp-config', ...[].concat(mcp));

    const dirs = params.add_dirs || this.addDirs;
    if (dirs) args.push('--add-dir', ...[].concat(dirs));

    return { args, prompt: extractPrompt(params) };
  }

  _exec(args, prompt) {
    return new Promise((resolve, reject) => {
      const child = spawn(this.claudePath, args, {
        cwd: this.cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      child.stdin.end(prompt);
      let stdout = '', stderr = '';
      child.stdout.on('data', d => { stdout += d; });
      child.stderr.on('data', d => { stderr += d; });
      child.on('error', reject);
      child.on('close', code => {
        try {
          const parsed = JSON.parse(stdout);
          resolve(parsed);
        } catch {
          if (code !== 0) {
            const err = new Error(`claude exited with code ${code}: ${stderr || stdout}`);
            err.exitCode = code;
            err.stderr = stderr;
            return reject(err);
          }
          resolve({ result: stdout.trim(), session_id: null, usage: {} });
        }
      });
    });
  }

  async *_streamLines(args, prompt) {
    const child = spawn(this.claudePath, args, {
      cwd: this.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.end(prompt);
    let buf = '';
    for await (const chunk of child.stdout) {
      buf += chunk.toString();
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const ln of lines) {
        if (!ln.trim()) continue;
        try { yield JSON.parse(ln); } catch {}
      }
    }
    if (buf.trim()) {
      try { yield JSON.parse(buf); } catch {}
    }
  }
}

function extractPrompt(params) {
  if (params.prompt) return params.prompt;
  const msgs = params.messages || [];
  if (!msgs.length) return '';
  // When continuing a session, only send the latest user message
  if (params.session_id) {
    const last = [...msgs].reverse().find(m => m.role === 'user');
    return last ? textOf(last.content) : '';
  }
  if (msgs.length === 1) return textOf(msgs[0].content);
  // Multi-message: format as labeled turns
  return msgs.map(m => {
    const tag = m.role === 'user' ? 'Human' : m.role === 'assistant' ? 'Assistant' : 'System';
    return `${tag}: ${textOf(m.content)}`;
  }).join('\n\n');
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter(b => b.type === 'text').map(b => b.text).join('\n');
  return JSON.stringify(content);
}

function formatResponse(raw) {
  return {
    id: raw.session_id || raw.uuid || null,
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: raw.result || '' }],
    model: Object.keys(raw.modelUsage || {})[0] || null,
    stop_reason: raw.stop_reason || 'end_turn',
    usage: {
      input_tokens: raw.usage?.input_tokens || 0,
      output_tokens: raw.usage?.output_tokens || 0,
      cache_creation_input_tokens: raw.usage?.cache_creation_input_tokens || 0,
      cache_read_input_tokens: raw.usage?.cache_read_input_tokens || 0,
    },
    session_id: raw.session_id || null,
    cost_usd: raw.total_cost_usd || 0,
    duration_ms: raw.duration_ms || 0,
    num_turns: raw.num_turns || 1,
  };
}

module.exports = { Claude, ClaudeError, MessageStream, Auth };
module.exports.default = Claude;
