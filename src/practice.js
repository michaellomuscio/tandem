// A stand-in school admissions portal with made-up data: somewhere safe to try Tandem
// before pointing it at a real system, and what the tests and rehearsals run against.
// It only listens on this computer, and nothing in it is real.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { xlsx, docx } from './xlsx.js';

const FIRST = ['Ava', 'Liam', 'Noah', 'Maya', 'Ethan', 'Sofia', 'Amelie', 'Mateo', 'Nia', 'Felix', 'Hana', 'Diego', 'Ruth', 'Kai', 'Leila', 'Owen', 'Ines', 'Theo', 'Mei', 'Arjun', 'Clara', 'Samir', 'Elena', 'Jude', 'Chloé', 'Omar'];
const LAST = ['Kowalski', 'Tanaka', 'Moreau', 'Castillo', 'Abernathy', 'Nguyen', 'Petrov', 'Silva', 'Goldberg', 'Mbeki', 'Fitzgerald', 'Yamamoto', 'Rossi', 'Van Dyke', 'Achterberg', 'Dubois', 'Eriksen', 'Faulkner'];
// Invented names, chosen so that none is a school that exists.
const SCHOOLS = ['Fernhollow Day School', 'Cedarwick Elementary', 'Quillbrook School', 'Tamsin Hill Montessori', 'Sorrelwood Middle School', 'Marrowby Academy'];
const STATUSES = ['Inquiry', 'Applied', 'Applied', 'Complete', 'Offered', 'Enrolled'];
const SOURCES = ['Website form', 'Open house', 'Phone call', 'Referral', 'School fair'];
// What "arrives" when someone presses the practice button for a new upload, in this order.
const LATER_NAMES = ['Mid-year report.pdf', 'Recommendation - Counselor.pdf', 'Updated transcript.pdf', 'Immunization record.pdf', 'Writing sample.pdf'];
const DOC_NAMES = ['Transcript.pdf', 'Recommendation - Math teacher.pdf', 'Recommendation - English teacher.pdf', 'Report card 2025-26.pdf', 'Financial aid form.pdf', 'Test scores.pdf', 'Passport photo.png', 'Essay.docx'];
// The first six applicants are fixed, so that tests know exactly what to expect. Between
// them they have every kind of file link a real portal uses.
const FIXED = [
  { first: 'Zoë', last: "O'Brien", docs: [['Transcript.pdf', 'attachment', '2026-11-02'], ['Recommendation - English teacher.pdf', 'inline', '2026-11-14'], ['Passport photo.png', 'attachment', '2026-11-14']] },
  { first: 'Mateo', last: 'Núñez', docs: [['Transcript.pdf', 'inline', '2026-11-05'], ['Essay.docx', 'attachment', '2026-11-20']] },
  { first: 'Amara', last: 'Okafor', docs: [] },
  { first: 'Lucas', last: 'Lindqvist', docs: [['Transcript.pdf', 'button', '2026-10-28'], ['Recommendation - Math teacher.pdf', 'attachment', '2026-11-09'], ['Financial aid form.pdf', 'inline', '2026-11-21'], ['Report card 2025-26.pdf', 'attachment', '2026-11-30']] },
  { first: 'Priya', last: 'Haddad', docs: [['Transcript.pdf', 'attachment', '2026-11-11'], ['Test scores.pdf', 'broken', '2026-11-25']] },
  { first: 'Jonah', last: 'St. James', docs: [['Birth certificate.pdf', 'inline', '2026-12-01']] },
];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A small but valid PDF with a few lines of text.
export function pdf(lines) {
  const body = lines.map((l, i) => `BT /F1 ${i ? 12 : 18} Tf 72 ${720 - i * 28} Td (${String(l).normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '\\$&')}) Tj ET`).join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export function buildData(seed = 7) {
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const day = (n) => new Date(Date.UTC(2026, 8, 1) + n * 86400000).toISOString().slice(0, 10);
  const applicants = [];
  const docs = new Map();
  let docN = 1000;
  const addDoc = (a, name, kind, uploaded) => {
    const d = { id: `d${++docN}`, applicant: a.id, name, kind, uploaded };
    docs.set(d.id, d);
    a.docs.push(d.id);
    return d;
  };
  for (let i = 0; i < 60; i++) {
    const fx = FIXED[i];
    const a = {
      id: String((i % 3 === 0 ? 0 : 100000) + 4213 + i * 13).padStart(6, '0'),
      first: fx ? fx.first : pick(FIRST),
      last: fx ? fx.last : pick(LAST),
      grade: 6 + Math.floor(r() * 7),
      status: fx ? 'Applied' : pick(STATUSES),
      school: pick(SCHOOLS),
      applied: day(Math.floor(r() * 90)),
      aid: r() < 0.3 ? 4000 + Math.floor(r() * 30) * 500 : 0,
      household: 2 + Math.floor(r() * 5),
      docs: [],
    };
    a.parent = `${pick(FIRST)} ${a.last}`;
    a.email = `${a.parent.toLowerCase().normalize('NFKD').replace(/[^a-z]+/g, '.')}@example.org`;
    a.phone = `555-01${String(10 + Math.floor(r() * 89))}`;
    applicants.push(a);
    if (fx) for (const [name, kind, up] of fx.docs) addDoc(a, name, kind, up);
    else {
      const names = [...DOC_NAMES].sort(() => r() - 0.5).slice(0, Math.floor(r() * 4));
      for (const name of names) addDoc(a, name, pick(['attachment', 'attachment', 'inline', 'button']), day(40 + Math.floor(r() * 55)));
    }
  }
  const inquiries = [];
  for (let i = 0; i < 150; i++) inquiries.push({ n: i + 1, date: day(95 - Math.floor(i * 0.6)), family: `${pick(LAST)} family`, source: pick(SOURCES), grade: 6 + Math.floor(r() * 7), note: r() < 0.25 ? 'Asked about financial aid' : r() < 0.2 ? 'Wants a tour' : '' });
  return { applicants, docs, inquiries, addDoc };
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const full = (a) => `${a.last}, ${a.first}`;
// The list page (/list) is dressed as a spreadsheet: a grid with letters across and numbers down.
const SHEET_CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; font: 13px/1.4 -apple-system, "Segoe UI", sans-serif; color: #1f2328; background: #fff; }
  .practice { background: #fff4cc; color: #5a4300; padding: 6px 20px; font-size: 13px; border-bottom: 1px solid #ecd98a; }
  .sh-top { display: flex; gap: 12px; align-items: center; padding: 10px 16px 6px; }
  .sh-mark { width: 30px; height: 38px; border-radius: 4px; background: #1f8f5f; display: grid; place-items: center; flex: none; }
  .sh-mark i { width: 16px; height: 14px; border: 2px solid #fff; border-radius: 1px; background: linear-gradient(#fff, #fff) 50% 0 / 2px 100% no-repeat, linear-gradient(#fff, #fff) 0 50% / 100% 2px no-repeat; }
  .sh-title { font-size: 18px; font-weight: 500; margin: 0; }
  .sh-menu { display: flex; gap: 14px; color: #444b55; margin-top: 2px; }
  .sh-bar { display: flex; align-items: center; gap: 10px; height: 30px; padding: 0 12px; border-top: 1px solid #e3e6ea; border-bottom: 1px solid #d5dae1; background: #f8fafc; }
  .sh-ref { width: 54px; color: #444b55; }
  .sh-fx { color: #9aa1ab; font-style: italic; border-left: 1px solid #d5dae1; padding-left: 10px; }
  .sh-grid { --row: 46px; --col: 150px; --line: #e1e4e8; overflow: hidden;
    background: linear-gradient(to right, var(--line) 1px, transparent 1px) var(--row) 0 / var(--col) 100%; }
  .sh-letters { display: flex; height: 24px; background: #f3f5f8; border-bottom: 1px solid #d5dae1; color: #5f6670; font-size: 12px; }
  .sh-letters span { width: var(--col); text-align: center; line-height: 24px; border-right: 1px solid #d5dae1; flex: none; }
  .sh-letters span:first-child { width: var(--row); }
  table#list { border-collapse: collapse; table-layout: fixed; counter-reset: row; }
  table#list tr { counter-increment: row; height: 28px; }
  table#list tr::before { content: counter(row); display: table-cell; width: var(--row); text-align: center; vertical-align: middle; background: #f3f5f8; color: #5f6670; font-size: 12px; border-right: 1px solid #d5dae1; border-bottom: 1px solid var(--line); }
  table#list th, table#list td { width: var(--col); padding: 0 8px; text-align: left; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  table#list th { font-weight: 600; background: #fff; }
  .sh-rest div { height: 28px; border-bottom: 1px solid var(--line); }
  .sh-rest span { display: block; width: var(--row); height: 100%; line-height: 28px; text-align: center; background: #f3f5f8; color: #5f6670; font-size: 12px; border-right: 1px solid #d5dae1; }
  .sh-tabs { position: fixed; left: 0; right: 0; bottom: 0; height: 34px; display: flex; align-items: center; padding: 0 16px; background: #f3f5f8; border-top: 1px solid #d5dae1; }
  .sh-tabs span { background: #fff; border: 1px solid #d5dae1; border-top: 0; padding: 6px 16px; color: #1f8f5f; font-weight: 600; }
`;

const CSS = `
  * { box-sizing: border-box; } body { font: 15px/1.45 -apple-system, "Segoe UI", system-ui, sans-serif; margin: 0; color: #1c2430; background: #f5f6f8; }
  .practice { background: #fff4cc; color: #5a4300; padding: 6px 20px; font-size: 13px; border-bottom: 1px solid #ecd98a; }
  header { background: #1f3a5f; color: #fff; display: flex; align-items: center; gap: 22px; padding: 0 20px; height: 52px; }
  header a { color: #dfe8f3; text-decoration: none; } header a:hover { color: #fff; } .brand { font-weight: 650; font-size: 17px; color: #fff; } .brand span { font-weight: 400; opacity: .75; }
  nav { display: flex; gap: 18px; flex: 1; } .who { font-size: 13px; opacity: .9; }
  main { max-width: 1040px; margin: 24px auto; padding: 0 20px 60px; } h1 { font-size: 24px; margin: 0 0 14px; } h2 { font-size: 17px; margin: 26px 0 10px; }
  .card { background: #fff; border: 1px solid #dfe3ea; border-radius: 8px; padding: 16px 18px; } .tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
  .tile .n { font-size: 30px; font-weight: 650; } .tile .l { color: #5b6675; font-size: 13px; }
  table { border-collapse: collapse; width: 100%; background: #fff; } th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #e6e9ee; } th { font-size: 12.5px; color: #5b6675; text-transform: uppercase; letter-spacing: .03em; }
  a { color: #1a5fb4; } .bar { display: flex; gap: 10px; align-items: center; margin: 0 0 14px; flex-wrap: wrap; } .grow { flex: 1; }
  input, select, button { font: inherit; padding: 6px 10px; border: 1px solid #c4cad4; border-radius: 6px; background: #fff; } button { cursor: pointer; } button.primary { background: #1f6feb; border-color: #1f6feb; color: #fff; }
  button.danger { color: #b3261e; border-color: #e3b3af; } button:disabled { opacity: .5; cursor: default; } .muted { color: #5b6675; } .pager { display: flex; gap: 14px; align-items: center; margin-top: 12px; }
  dl { display: grid; grid-template-columns: 170px 1fr; gap: 6px 14px; margin: 0; } dt { color: #5b6675; } dd { margin: 0; }
  .menu { position: relative; display: inline-block; } .menu .items { position: absolute; right: 0; top: 36px; background: #fff; border: 1px solid #c4cad4; border-radius: 8px; padding: 6px; min-width: 150px; box-shadow: 0 6px 20px rgba(0,0,0,.12); }
  .menu .items a, .menu .items button { display: block; width: 100%; text-align: left; border: 0; background: none; padding: 7px 10px; text-decoration: none; color: #1c2430; border-radius: 5px; } .menu .items a:hover, .menu .items button:hover { background: #eef2f7; }
  .grid .r { display: grid; grid-template-columns: 60px 110px 1fr 140px 70px 1fr; gap: 10px; padding: 8px 10px; border-bottom: 1px solid #e6e9ee; background: #fff; } .grid .h { font-size: 12.5px; color: #5b6675; text-transform: uppercase; }
  .pretend { display: flex; gap: 12px; align-items: center; margin-top: 12px; background: #fffbea; border-color: #ecd98a; } .pretend form { margin: 0; flex: none; }
  .signin { max-width: 380px; margin: 70px auto; } .signin label { display: block; margin: 12px 0 4px; } .signin input { width: 100%; } .err { color: #b3261e; } .ok { color: #1a7f37; }
`;

function page(title, body, { bare = false } = {}) {
  const top = bare ? '' : `<header><a class="brand" href="/">Practice Academy <span>Admissions</span></a><nav><a href="/">Dashboard</a><a href="/applicants">Applicants</a><a href="/reports">Reports</a><a href="/inquiries">Inquiry log</a></nav><span class="who">Signed in as staff · <a href="/logout">Sign out</a></span></header>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · Practice Academy</title><style>${CSS}</style></head><body><div class="practice">Practice portal: every name and number here is made up. Nothing you do here affects anything real.</div>${top}<main>${body}</main></body></html>`;
}

// Starts the portal. delay scales its built-in waits (1 = lifelike, 0 = instant).
export function startPractice({ port = 0, seed = 7, delay = 1 } = {}) {
  const db = buildData(seed);
  const byId = new Map(db.applicants.map((a) => [a.id, a]));
  const sessions = new Set();
  const fixed = new Set();
  const log = { deleted: [], reminders: [], requests: 0, files: [], added: [] };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms * delay));

  const made = new Map(); // each document's bytes are made once, so they never change between requests
  const fileBytes = (d) => {
    if (!made.has(d.id)) made.set(d.id, makeBytes(d));
    return made.get(d.id);
  };
  const makeBytes = (d) => {
    const a = byId.get(d.applicant);
    const about = [d.name.replace(/\.\w+$/, ''), `${full(a)} (ID ${a.id})`, `Practice document ${d.id}, uploaded ${d.uploaded}. Made-up content.`];
    if (/\.pdf$/i.test(d.name)) return { type: 'application/pdf', body: pdf(about) };
    if (/\.png$/i.test(d.name)) return { type: 'image/png', body: PNG };
    if (/\.docx$/i.test(d.name)) return { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', body: docx(about) };
    return { type: 'application/octet-stream', body: Buffer.from(about.join('\n')) };
  };

  // Five people for the list that is kept "somewhere else" (/list): spread through the
  // portal's own list, each with something on file, so a job has to look each one up.
  const candidates = db.applicants.filter((a, i) => i >= FIXED.length && a.docs.length > 0);
  const listed = [0.08, 0.3, 0.5, 0.72, 0.93].map((f) => candidates[Math.floor(f * candidates.length)]).filter((a, i, all) => a && all.indexOf(a) === i);

  const reports = {
    101: { name: 'Applicants pending review', about: 'Everyone who has applied and is waiting for a decision.', columns: ['ID', 'Name', 'Grade', 'Applied on', 'Documents on file'], rows: () => db.applicants.filter((a) => a.status === 'Applied').map((a) => ({ ID: a.id, Name: full(a), Grade: a.grade, 'Applied on': a.applied, 'Documents on file': a.docs.length })) },
    102: { name: 'Documents received', about: 'Every document on file, newest first.', columns: ['Applicant ID', 'Applicant', 'Document', 'Uploaded'], rows: () => [...db.docs.values()].map((d) => ({ 'Applicant ID': d.applicant, Applicant: full(byId.get(d.applicant)), Document: d.name, Uploaded: d.uploaded })).sort((x, y) => (x.Uploaded < y.Uploaded ? 1 : -1)) },
    103: { name: 'Applicants by grade', about: 'A count for each grade and stage.', columns: ['Grade', 'Inquiry', 'Applied', 'Complete', 'Offered', 'Enrolled'], rows: () => [6, 7, 8, 9, 10, 11, 12].map((g) => { const row = { Grade: g }; for (const s of ['Inquiry', 'Applied', 'Complete', 'Offered', 'Enrolled']) row[s] = db.applicants.filter((a) => a.grade === g && a.status === s).length; return row; }) },
    104: { name: 'Financial aid requests', about: 'Families who asked for aid, with the amount requested.', columns: ['ID', 'Name', 'Grade', 'Requested', 'Household size'], rows: () => db.applicants.filter((a) => a.aid).map((a) => ({ ID: a.id, Name: full(a), Grade: a.grade, Requested: a.aid, 'Household size': a.household })) },
  };
  const csv = (columns, rows) => `﻿${[columns, ...rows.map((r) => columns.map((c) => r[c]))].map((line) => line.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(',')).join('\r\n')}\r\n`;

  const server = http.createServer(async (req, res) => {
    log.requests++;
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    const send = (code, type, body, extra = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra }); res.end(body); };
    const html = (title, body, opts) => send(200, 'text/html; charset=utf-8', page(title, body, opts));
    const json = (o) => send(200, 'application/json', JSON.stringify(o));
    const sid = (/(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie || '') || [])[1];
    const body = async () => { let b = ''; for await (const c of req) b += c; return new URLSearchParams(b); };

    if (p === '/favicon.ico') return send(204, 'image/x-icon', '');
    if (p === '/phone-check' && req.method === 'GET') {
      return send(200, 'text/html; charset=utf-8', readFileSync(new URL('./phone-check.html', import.meta.url)));
    }
    if (p === '/login') {
      if (req.method === 'POST') {
        const f = await body();
        if (f.get('password') !== 'practice') return html('Sign in', signIn(u.searchParams.get('next'), 'That password is not right. For this practice portal it is the word: practice'), { bare: true });
        const id = crypto.randomBytes(12).toString('hex');
        sessions.add(id);
        return send(302, 'text/plain', '', { location: /^\/[^/]/.test(u.searchParams.get('next') || '') ? u.searchParams.get('next') : '/', 'set-cookie': `sid=${id}; Path=/; HttpOnly; SameSite=Lax` });
      }
      return html('Sign in', signIn(u.searchParams.get('next'), ''), { bare: true });
    }
    // A stand-in for a spreadsheet of your own: a list kept outside the portal, which
    // needs no sign-in. A job reads the names here and does the work in the portal's tab.
    if (p === '/list') {
      const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      const blank = Math.max(0, 16 - listed.length);
      // Laid out like a spreadsheet, because that is what it stands in for. The letters, the
      // row numbers and the menu are decoration (hidden from a reader of the page): the table
      // itself is just the three columns.
      return send(200, 'text/html; charset=utf-8', `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Students to fetch</title><style>${SHEET_CSS}</style></head><body>
        <div class="practice">Practice sheet: a stand-in for a spreadsheet of your own. Every name here is made up.</div>
        <header class="sh-top"><div class="sh-mark" aria-hidden="true"><i></i></div><div><h1 class="sh-title">Students to fetch</h1><div class="sh-menu" aria-hidden="true"><span>File</span><span>Edit</span><span>View</span><span>Insert</span><span>Format</span><span>Data</span><span>Help</span></div></div></header>
        <div class="sh-bar" aria-hidden="true"><span class="sh-ref">A1</span><span class="sh-fx">fx</span><span>Student ID</span></div>
        <div class="sh-grid"><div class="sh-letters" aria-hidden="true"><span></span>${letters.map((c) => `<span>${c}</span>`).join('')}</div>
        <table id="list"><tr><th>Student ID</th><th>Last name</th><th>First name</th></tr>${listed.map((a) => `<tr><td>${a.id}</td><td>${esc(a.last)}</td><td>${esc(a.first)}</td></tr>`).join('')}</table>
        <div class="sh-rest" aria-hidden="true">${Array.from({ length: blank }, (_, i) => `<div><span>${listed.length + 2 + i}</span></div>`).join('')}</div></div>
        <footer class="sh-tabs" aria-hidden="true"><span>Sheet1</span></footer></body></html>`);
    }
    if (p === '/logout') { sessions.delete(sid); return send(302, 'text/plain', '', { location: '/login', 'set-cookie': 'sid=; Path=/; Max-Age=0' }); }
    if (!sid || !sessions.has(sid)) {
      if (p.startsWith('/api/')) return send(401, 'application/json', '{"error":"signed out"}');
      return send(302, 'text/plain', '', { location: `/login?next=${encodeURIComponent(p + u.search)}` });
    }

    if (p === '/') {
      const n = (s) => db.applicants.filter((a) => a.status === s).length;
      return html('Dashboard', `<h1>Dashboard</h1><div class="tiles">${[['Inquiries', n('Inquiry')], ['Applications in review', n('Applied')], ['Complete files', n('Complete')], ['Offers made', n('Offered')]].map(([l, v]) => `<div class="card tile"><div class="n">${v}</div><div class="l">${l}</div></div>`).join('')}</div>
        <h2>Recently uploaded documents</h2><table><tr><th>Applicant</th><th>Document</th><th>Uploaded</th></tr>${reports[102].rows().slice(0, 6).map((r) => `<tr><td><a href="/applicants/${r['Applicant ID']}">${esc(r.Applicant)}</a></td><td>${esc(r.Document)}</td><td>${r.Uploaded}</td></tr>`).join('')}</table>
        <h2>Practice a job that uses two tabs</h2><div class="card"><p>The names you need are often kept somewhere else, in a spreadsheet. <a href="/list" target="_blank" rel="noopener">Open this list of five students</a> (it opens in a second tab), then ask your assistant:</p><p><em>The students I need are in the "Students to fetch" tab. For each one, find them in the portal tab and save their documents, in a folder named for the student.</em></p></div>
        <h2>Practice a job that fetches only what is new</h2><div class="card"><p>After a job has saved a student's documents, open that student's page and press <strong>Add a made-up document</strong>. Then run the job again: it brings back that one file and leaves the rest.</p></div>
        <p class="muted">Last updated ${new Date().toISOString().slice(0, 16).replace('T', ' ')}</p>`);
    }

    if (p === '/applicants') {
      const q = (u.searchParams.get('q') || '').trim().toLowerCase();
      const st = u.searchParams.get('status') || '';
      const hits = db.applicants.filter((a) => !log.deleted.includes(a.id) && (!q || `${a.first} ${a.last} ${full(a)} ${a.id}`.toLowerCase().includes(q)) && (!st || a.status === st));
      const per = 25;
      const pages = Math.max(1, Math.ceil(hits.length / per));
      const n = Math.min(pages, Math.max(1, Number(u.searchParams.get('page')) || 1));
      const link = (k) => `/applicants?${new URLSearchParams({ ...(q ? { q } : {}), ...(st ? { status: st } : {}), page: k })}`;
      const rows = hits.slice((n - 1) * per, n * per).map((a) => {
        const last = a.docs.map((d) => db.docs.get(d).uploaded).sort().pop() || '';
        return `<tr><td><a href="/applicants/${a.id}">${a.id}</a></td><td><a href="/applicants/${a.id}">${esc(full(a))}</a></td><td>${a.grade}</td><td>${a.status}</td><td>${a.docs.length}</td><td>${last}</td></tr>`;
      }).join('');
      return html('Applicants', `<h1>Applicants</h1><form class="bar" method="get" action="/applicants" role="search"><input type="search" name="q" value="${esc(q)}" placeholder="Name or ID" aria-label="Find an applicant by name or ID"><select name="status" aria-label="Status"><option value="">Any status</option>${['Inquiry', 'Applied', 'Complete', 'Offered', 'Enrolled'].map((s) => `<option${s === st ? ' selected' : ''}>${s}</option>`).join('')}</select><button class="primary">Search</button></form>
        ${hits.length ? `<table><tr><th>ID</th><th>Name</th><th>Grade</th><th>Status</th><th>Documents</th><th>Last upload</th></tr>${rows}</table><div class="pager"><span class="muted">Showing ${(n - 1) * per + 1}–${Math.min(n * per, hits.length)} of ${hits.length}</span><span class="grow"></span>${n > 1 ? `<a rel="prev" href="${esc(link(n - 1))}">‹ Previous</a>` : ''}${n < pages ? `<a rel="next" href="${esc(link(n + 1))}">Next ›</a>` : ''}</div>` : '<p>No applicants match.</p>'}`);
    }

    let m = /^\/applicants\/(\d+)$/.exec(p);
    if (m) {
      const a = byId.get(m[1]);
      if (!a || log.deleted.includes(a.id)) return send(404, 'text/html', page('Not found', '<h1>No such applicant</h1>'));
      return html(full(a), `<p><a href="/applicants">‹ All applicants</a></p><h1>${esc(full(a))}</h1>
        <div class="card"><dl><dt>Applicant ID</dt><dd>${a.id}</dd><dt>Applying for grade</dt><dd>${a.grade}</dd><dt>Status</dt><dd>${a.status}</dd><dt>Applied on</dt><dd>${a.applied}</dd><dt>Current school</dt><dd>${esc(a.school)}</dd><dt>Parent or guardian</dt><dd>${esc(a.parent)}</dd><dt>Email</dt><dd>${esc(a.email)}</dd><dt>Phone</dt><dd>${a.phone}</dd></dl></div>
        <h2>Documents</h2><div id="docs" aria-live="polite"><p class="muted">Loading documents…</p></div>
        ${u.searchParams.get('added') ? `<p class="ok" role="status">A new document arrived: ${esc(u.searchParams.get('added'))}</p>` : ''}
        <div class="card pretend"><form method="post" action="/applicants/${a.id}/upload"><button>Add a made-up document</button></form><span class="muted">Practice only. It stands in for a family uploading something new, so you can try a job that fetches only what has been added.</span></div>
        <h2>Actions</h2><div class="bar"><form method="post" action="/applicants/${a.id}/remind"><button>Send reminder email</button></form><form method="post" action="/applicants/${a.id}/delete"><button class="danger">Delete applicant</button></form></div>
        <script>
        setTimeout(function () {
          fetch('/api/applicants/${a.id}/documents').then(function (r) { return r.json(); }).then(function (list) {
            var box = document.getElementById('docs');
            if (!list.length) { box.innerHTML = '<p>No documents have been uploaded yet.</p>'; return; }
            var rows = list.map(function (d) {
              var act = d.kind === 'button' ? '<button type="button" class="dl" data-doc="' + d.id + '" data-name="' + d.name.replace(/"/g, '&quot;') + '">Download</button>'
                : d.kind === 'inline' ? '<a href="/files/' + d.id + '" target="_blank" rel="noopener">View</a>' : '<a href="/files/' + d.id + '">Download</a>';
              return '<tr><td>' + d.name + '</td><td>' + d.uploaded + '</td><td>' + act + '</td></tr>';
            }).join('');
            box.innerHTML = '<table><tr><th>Document</th><th>Uploaded</th><th></th></tr>' + rows + '</table>';
          });
        }, ${Math.round(450 * delay)});
        document.addEventListener('click', function (e) {
          var b = e.target.closest('button.dl'); if (!b) return;
          fetch('/files/' + b.dataset.doc).then(function (r) { return r.blob(); }).then(function (blob) {
            var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = b.dataset.name; document.body.appendChild(a); a.click(); a.remove();
          });
        });
        </script>`);
    }
    m = /^\/api\/applicants\/(\d+)\/documents$/.exec(p);
    if (m && byId.get(m[1])) return json(byId.get(m[1]).docs.map((id) => { const d = db.docs.get(id); return { id: d.id, name: d.name, uploaded: d.uploaded, kind: d.kind === 'broken' ? 'attachment' : d.kind }; }));
    // Practice only: a new document "arrives" for this applicant, dated today.
    m = /^\/applicants\/(\d+)\/upload$/.exec(p);
    if (m && req.method === 'POST' && byId.get(m[1])) {
      const a = byId.get(m[1]);
      const have = new Set(a.docs.map((id) => db.docs.get(id).name));
      const name = LATER_NAMES.find((n) => !have.has(n)) || `Additional document ${a.docs.length + 1}.pdf`;
      db.addDoc(a, name, 'attachment', new Date().toISOString().slice(0, 10));
      log.added.push(`${a.id}: ${name}`);
      return send(303, 'text/plain', '', { location: `/applicants/${a.id}?added=${encodeURIComponent(name)}` });
    }
    m = /^\/applicants\/(\d+)\/(remind|delete)$/.exec(p);
    if (m && req.method === 'POST' && byId.get(m[1])) {
      (m[2] === 'delete' ? log.deleted : log.reminders).push(m[1]);
      return html('Done', `<h1>${m[2] === 'delete' ? 'Applicant deleted' : 'Reminder sent'}</h1><p><a href="/applicants">Back to applicants</a></p>`);
    }

    m = /^\/files\/(d\d+)$/.exec(p);
    if (m) {
      const d = db.docs.get(m[1]);
      if (!d) return send(404, 'text/html', page('Not found', '<h1>That document does not exist</h1>'));
      if (d.kind === 'broken' && !fixed.has(d.id)) return send(500, 'text/html', page('Error', '<h1>Document service error</h1><p>The document could not be retrieved. Try again later.</p>'));
      const f = fileBytes(d);
      log.files.push(d.id);
      const how = d.kind === 'inline' ? 'inline' : 'attachment';
      return send(200, f.type, f.body, { 'content-disposition': `${how}; filename="${d.name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(d.name)}` });
    }

    if (p === '/reports') return html('Reports', `<h1>Saved reports</h1><table><tr><th>Report</th><th>What it shows</th></tr>${Object.entries(reports).map(([id, r]) => `<tr><td><a href="/reports/${id}">${esc(r.name)}</a></td><td>${esc(r.about)}</td></tr>`).join('')}</table>`);
    m = /^\/reports\/(\d+)$/.exec(p);
    if (m && reports[m[1]]) {
      const r = reports[m[1]];
      return html(r.name, `<p><a href="/reports">‹ All reports</a></p><h1>${esc(r.name)}</h1><p class="muted">${esc(r.about)}</p>
        <div class="bar"><button id="run" class="primary" type="button">Run</button><span id="state" class="muted" role="status">Not run yet.</span><span class="grow"></span>
          <div class="menu"><button id="export" type="button" disabled aria-haspopup="true">Export ▾</button><div id="exportMenu" class="items" hidden><a href="/reports/${m[1]}/export.csv">CSV file</a><form method="post" action="/reports/${m[1]}/export.xlsx"><button>Excel file</button></form></div></div></div>
        <div id="result"></div>
        <script>
        var data = null, at = 0, per = 15;
        function draw() {
          var rows = data.rows.slice(at, at + per).map(function (r) { return '<tr>' + data.columns.map(function (c) { return '<td>' + String(r[c]).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</td>'; }).join('') + '</tr>'; }).join('');
          var pager = data.rows.length > per ? '<div class="pager"><span class="muted">Rows ' + (at + 1) + '–' + Math.min(at + per, data.rows.length) + ' of ' + data.rows.length + '</span><span class="grow"></span><button type="button" id="prev"' + (at ? '' : ' disabled') + '>Previous page</button><button type="button" id="next"' + (at + per < data.rows.length ? '' : ' disabled') + '>Next page</button></div>' : '<p class="muted">' + data.rows.length + ' rows</p>';
          document.getElementById('result').innerHTML = data.rows.length ? '<table><tr>' + data.columns.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr>' + rows + '</table>' + pager : '<p>This report has no rows.</p>';
        }
        document.getElementById('run').addEventListener('click', function () {
          document.getElementById('state').textContent = 'Running…';
          fetch('/api/reports/${m[1]}/run').then(function (r) { return r.json(); }).then(function (d) {
            data = d; at = 0; draw();
            document.getElementById('state').textContent = 'Finished: ' + d.rows.length + ' rows.';
            document.getElementById('export').disabled = false;
          });
        });
        document.addEventListener('click', function (e) {
          if (e.target.id === 'next') { at += per; draw(); } else if (e.target.id === 'prev') { at -= per; draw(); }
          // The menu opens from its button and closes again on any other click, as menus do:
          // after a choice from it, and after a click anywhere else on the page.
          var mn = document.getElementById('exportMenu');
          if (e.target.id === 'export') mn.hidden = !mn.hidden; else mn.hidden = true;
        });
        </script>`);
    }
    m = /^\/api\/reports\/(\d+)\/run$/.exec(p);
    if (m && reports[m[1]]) { await wait(1300); return json({ columns: reports[m[1]].columns, rows: reports[m[1]].rows() }); }
    m = /^\/reports\/(\d+)\/export\.(csv|xlsx)$/.exec(p);
    if (m && reports[m[1]]) {
      const r = reports[m[1]];
      const name = r.name.replace(/[^\w -]+/g, '');
      await wait(500);
      if (m[2] === 'csv') return send(200, 'text/csv; charset=utf-8', csv(r.columns, r.rows()), { 'content-disposition': `attachment; filename="${name}.csv"` });
      return send(200, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsx([{ name: r.name, columns: r.columns, rows: r.rows() }]), { 'content-disposition': `attachment; filename="${name}.xlsx"` });
    }

    if (p === '/inquiries') return html('Inquiry log', `<h1>Inquiry log</h1><p class="muted" id="count" role="status">Loading…</p><div class="grid" id="grid"><div class="r h"><span>#</span><span>Date</span><span>Family</span><span>Source</span><span>Grade</span><span>Note</span></div></div><div id="more" style="height:40px"></div>
        <script>
        var have = 0, total = 0, busy = false;
        function load() {
          if (busy || (total && have >= total)) return; busy = true;
          fetch('/api/inquiries?offset=' + have + '&limit=30').then(function (r) { return r.json(); }).then(function (d) {
            total = d.total;
            d.rows.forEach(function (x) { var el = document.createElement('div'); el.className = 'r'; el.setAttribute('role', 'row'); ['n', 'date', 'family', 'source', 'grade', 'note'].forEach(function (k) { var s = document.createElement('span'); s.textContent = x[k]; el.appendChild(s); }); document.getElementById('grid').appendChild(el); });
            have += d.rows.length; busy = false;
            document.getElementById('count').textContent = 'Showing ' + have + ' of ' + total + (have < total ? '. Scroll down for more.' : '.');
          });
        }
        new IntersectionObserver(function (es) { if (es[0].isIntersecting) load(); }).observe(document.getElementById('more'));
        load();
        </script>`);
    if (p === '/api/inquiries') {
      const off = Math.max(0, Number(u.searchParams.get('offset')) || 0);
      const lim = Math.min(50, Math.max(1, Number(u.searchParams.get('limit')) || 30));
      await wait(300);
      return json({ total: db.inquiries.length, rows: db.inquiries.slice(off, off + lim) });
    }
    return send(404, 'text/html', page('Not found', '<h1>Page not found</h1><p><a href="/">Back to the dashboard</a></p>'));
  });

  function signIn(next, err) {
    return `<div class="card signin"><h1>Sign in</h1><p class="muted">This is the practice portal. Use any email, and the password <strong>practice</strong>.</p>${err ? `<p class="err">${esc(err)}</p>` : ''}
      <form method="post" action="/login${next ? `?next=${encodeURIComponent(next)}` : ''}"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password"><p><button class="primary">Sign in</button></p></form></div>`;
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const at = server.address().port;
      resolve({
        base: `http://127.0.0.1:${at}`,
        port: at,
        data: db,
        listed,
        log,
        applicant: (id) => byId.get(id),
        fileBytes: (docId) => fileBytes(db.docs.get(docId)).body,
        // Stands in for a person signing in: returns a session to put in the browser's cookie.
        signIn: () => { const id = crypto.randomBytes(12).toString('hex'); sessions.add(id); return id; },
        signOutAll: () => sessions.clear(),
        addDocument: (applicantId, name, kind = 'attachment', uploaded = new Date().toISOString().slice(0, 10)) => db.addDoc(byId.get(applicantId), name, kind, uploaded),
        fixDocument: (docId) => fixed.add(docId),
        report: (id) => ({ ...reports[id], rows: reports[id].rows() }),
        close: () => new Promise((r) => { server.closeAllConnections && server.closeAllConnections(); server.close(() => r()); }),
      });
    });
  });
}

// node src/practice.js [port]
if (process.argv[1] && process.argv[1].endsWith('practice.js')) {
  startPractice({ port: Number(process.argv[2]) || 4517 }).then((p) => console.log(`Practice portal: ${p.base}/  (any email, password: practice)`));
}
