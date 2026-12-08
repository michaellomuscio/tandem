// A very small client for Chrome's debugging connection, used only for the Tandem panel
// (the panel is not a web page, so the page-driving library does not see it).
export class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Set();
    this.closed = false;
    this.onClose = null;
    ws.onmessage = (m) => {
      let d;
      try { d = JSON.parse(m.data); } catch { return; }
      if (d.id && this.pending.has(d.id)) {
        const [resolve, reject] = this.pending.get(d.id);
        this.pending.delete(d.id);
        if (d.error) reject(new Error(d.error.message || 'debugging connection error'));
        else resolve(d.result);
      } else if (d.method) {
        for (const fn of this.listeners) { try { fn(d); } catch (e) { console.error(new Date().toISOString(), 'panel event', e && e.message); } }
      }
    };
    ws.onclose = () => {
      this.closed = true;
      for (const [, reject] of this.pending.values()) reject(new Error('debugging connection closed'));
      this.pending.clear();
      if (this.onClose) this.onClose();
    };
    ws.onerror = () => {};
  }

  static connect(url, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      if (typeof WebSocket === 'undefined') return reject(new Error('this Node is too old (22 or newer is needed)'));
      const ws = new WebSocket(url);
      const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('timed out')); }, timeoutMs);
      ws.onopen = () => { clearTimeout(timer); resolve(new Cdp(ws)); };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('could not connect')); };
    });
  }

  send(method, params = {}, sessionId) {
    if (this.closed) return Promise.reject(new Error('debugging connection closed'));
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, [resolve, reject]);
      const msg = { id, method, params };
      if (sessionId) msg.sessionId = sessionId;
      try { this.ws.send(JSON.stringify(msg)); } catch (e) { this.pending.delete(id); reject(e); }
    });
  }

  on(fn) { this.listeners.add(fn); }
  close() { try { this.ws.close(); } catch {} }
}
