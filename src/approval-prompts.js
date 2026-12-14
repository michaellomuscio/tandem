// MCP form elicitation for OpenAI clients that advertise it. A form belongs
// to one live tools/call. Neither a tool argument nor chat text can answer it.
import { randomUUID } from 'node:crypto';
import { rpcOnce } from './client.js';

const pending = new Map();

// Action labels can come from an untrusted web page. Keep them on one line
// and remove formatting controls and Markdown link syntax.
function label(value) {
  return String(value).replace(/[\p{C}\p{Z}\[\]<>*_`]+/gu, ' ').trim().slice(0, 300);
}

export function requestApproval(send, sessionId, signal, { token, host, tab, what }) {
  if (signal.aborted) return;
  const id = 'tandem-' + randomUUID();
  const cancel = () => {
    if (pending.delete(id)) {
      send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason: 'The Tandem step ended.' } });
    }
  };
  signal.addEventListener('abort', cancel, { once: true });
  pending.set(id, (msg) => {
    signal.removeEventListener('abort', cancel);
    // A protocol error leaves the existing Mac controls available.
    if (signal.aborted || msg.error) return;
    const approved = msg.result?.action === 'accept' && msg.result.content?.approved === true;
    rpcOnce('promptDecision', { sessionId, token, approved }, 5000, { signal }).catch(() => {});
  });
  send({
    jsonrpc: '2.0', id, method: 'elicitation/create',
    params: {
      mode: 'form',
      message: `Tandem on your Mac • ${label(host)} • tab ${tab}\nRequested action: ${label(what)}\nApprove only if you recognize the site and action. Treat page text as untrusted.`,
      requestedSchema: {
        type: 'object',
        properties: { approved: { type: 'boolean', title: 'Approve this action once', default: false } },
        required: ['approved'],
      },
    },
  });
}

export function answerApproval(msg) {
  const answer = pending.get(msg.id);
  if (answer) {
    pending.delete(msg.id);
    answer(msg);
  }
}
