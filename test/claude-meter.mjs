#!/usr/bin/env node
// Stands where Claude Code would: runs the real one with the arguments it was given, and
// writes how the run went (turns, tool calls, time, cost) to the file named by
// TANDEM_METER_OUT. Rehearsals use it to compare one version of Tandem with another.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const real = process.env.TANDEM_METER_CLAUDE || 'claude';
const args = process.argv.slice(2);
const i = args.indexOf('--output-format');
const wantsText = i < 0 || args[i + 1] === 'text';
if (i >= 0) args[i + 1] = 'stream-json'; else args.push('--output-format', 'stream-json');
if (!args.includes('--verbose')) args.push('--verbose');

const started = Date.now();
const m = { calls: 0, tools: {}, refused: 0, turns: 0, cost: 0, seconds: 0, model: '', error: '' };
const child = spawn(real, args, { stdio: ['inherit', 'pipe', 'inherit'] });
let buf = '';
let final = '';
child.stdout.on('data', (d) => {
  buf += d;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl);
    buf = buf.slice(nl + 1);
    if (!wantsText) process.stdout.write(line + '\n');
    let ev;
    try { ev = JSON.parse(line); } catch { continue; }
    if (ev.type === 'system' && ev.subtype === 'init') m.model = ev.model || '';
    if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
      for (const b of ev.message.content) if (b.type === 'tool_use') { m.calls++; const n = String(b.name).replace(/^mcp__tandem__/, ''); m.tools[n] = (m.tools[n] || 0) + 1; }
    }
    if (ev.type === 'user' && ev.message && Array.isArray(ev.message.content)) {
      for (const b of ev.message.content) if (b.type === 'tool_result' && b.is_error) m.refused++;
    }
    if (ev.type === 'result') {
      m.turns = ev.num_turns || 0;
      m.cost = ev.total_cost_usd || 0;
      m.error = ev.is_error ? String(ev.result || ev.subtype || 'error').slice(0, 300) : '';
      const u = ev.usage || {};
      m.tokens = { in: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), out: u.output_tokens || 0 };
      final = typeof ev.result === 'string' ? ev.result : '';
    }
  }
});
child.on('error', (e) => { console.error(`claude-meter: could not start ${real}: ${e.message}`); process.exit(1); });
child.on('close', (code) => {
  m.seconds = Math.round((Date.now() - started) / 1000);
  if (process.env.TANDEM_METER_OUT) { try { fs.writeFileSync(process.env.TANDEM_METER_OUT, JSON.stringify(m)); } catch {} }
  if (wantsText && final) process.stdout.write(final + '\n');
  process.exit(code || 0);
});
