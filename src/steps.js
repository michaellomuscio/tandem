// One plain line for each thing Claude does in the browser, shared by the panel's chat and
// by a routine's live progress.
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const quote = (s) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t ? ` "${t.slice(0, 40)}${t.length > 40 ? '…' : ''}"` : ''; };

export function stepText(name, input = {}) {
  const tool = String(name).replace(/^mcp__tandem__/, '');
  const host = hostOf(input.url || '');
  const pages = Array.isArray(input.pages) ? input.pages.length : 0;
  const words = {
    status: 'Checked the browser',
    open_tab: host ? `Opened ${host}` : 'Opened a tab',
    navigate: host ? `Went to ${host}` : 'Went to a page',
    history: input.action === 'reload' ? 'Reloaded the page' : `Went ${input.action || 'back'}`,
    close_tab: 'Closed a tab',
    snapshot: input.query ? `Looked for${quote(input.query)} on the page` : 'Read the page',
    read: 'Read part of the page',
    screenshot: 'Looked at the page',
    click: 'Clicked on the page',
    click_at: 'Clicked on the page',
    hover: 'Pointed at something on the page',
    type: 'Typed into the page',
    paste: 'Typed into the page',
    press: `Pressed${quote(input.key) || ' a key'}`,
    select: 'Chose an option',
    drag: 'Dragged something',
    scroll: 'Scrolled',
    wait_for: 'Waited for the page',
    upload_file: 'Attached a file',
    downloads: 'Checked the downloads',
    save_pdf: 'Saved the page as a PDF',
    save_files: input.dry_run ? 'Looked at which files the page offers' : pages ? `Fetched the files from ${pages} page${pages === 1 ? '' : 's'}` : 'Saved the files from the page',
    read_table: input.file ? `Read the list in ${String(input.file).split('/').pop().slice(0, 60)}` : /docs\.google\.com\/spreadsheets\//.test(input.url || '') ? 'Read the Google Sheet' : 'Read the list',
    recipe: input.name ? 'Read the notes for this kind of job' : 'Looked up the notes for common jobs',
    check_new: 'Checked what is new',
    mark_seen: 'Noted what it has already fetched',
    save_routine: `Wrote the routine${quote(input.name)}`,
    routines: 'Looked at your routines',
    start_routine: `Started the routine${quote(input.name)}`,
    end_routine: 'Finished the routine',
    diagnostics: 'Checked the page for problems',
    expect_dialog: 'Got ready for a pop-up',
    check_sign_in: 'Checked a sign-in',
    request_user_takeover: 'Asked you to take over',
    wait_for_user: 'Waiting for you',
    extract: input.save_as ? 'Saved the information on the page to a file' : 'Collected information from the page',
    inspect: 'Looked closely at part of the page',
    collect_pages: 'Collected the pages of a list',
    capture_responses: input.action === 'save' ? 'Saved the data behind the page' : 'Watched what the page loads',
  };
  return words[tool] || `Used ${tool.replace(/_/g, ' ')}`;
}

// Steps that can say exactly what they did once the page has answered: "Clicked “Run”" tells
// the person watching more than "Clicked on the page". Until then they show the plain wording.
const NAMED = new Set(['click', 'type', 'paste', 'select']);
export const namesItself = (name) => NAMED.has(String(name).replace(/^mcp__tandem__/, ''));
// The line for a finished step, taken from what the tool answered ('' = keep the first wording).
// Only the name of the thing on the page is used, never what was typed into it.
export function doneText(name, content) {
  const tool = String(name).replace(/^mcp__tandem__/, '');
  if (!NAMED.has(tool)) return '';
  const firstLine = resultText(content).split('\n').map((l) => l.trim()).find(Boolean) || '';
  const named = (re) => {
    const m = re.exec(firstLine);
    const t = m ? m[1].replace(/\s+/g, ' ').trim() : '';
    return t ? `“${t.slice(0, 48)}${t.length > 48 ? '…' : ''}”` : '';
  };
  if (tool === 'click') { const n = named(/^Clicked ["“](.*?)["”]\.(?:\s|$)/); return n ? `Clicked ${n}` : ''; }
  if (tool === 'select') { const n = named(/^Selected ["“](.*?)["”]\.(?:\s|$)/); return n ? `Chose ${n}` : ''; }
  const n = named(/^(?:Typed|Pasted \d+ characters) into ["“](.*?)["”](?: and pressed Enter)?\.(?:\s|$)/);
  return n ? `Typed into ${n}` : '';
}

export function resultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (c && c.type === 'text' ? c.text : '')).join(' ');
  return '';
}

// For the tools whose outcome is worth a few words ("Saved 3 files…", "nothing new"), the
// first line of what they answered. Other steps just get their tick.
const TELLS = new Set(['save_files', 'read_table', 'collect_pages', 'check_new', 'check_sign_in', 'downloads', 'capture_responses']);
export function outcomeOf(name, content) {
  const tool = String(name).replace(/^mcp__tandem__/, '');
  if (!TELLS.has(tool)) return '';
  const firstLine = resultText(content).split('\n').map((l) => l.trim()).find(Boolean) || '';
  if (!firstLine || /^Tab t\d+:/.test(firstLine)) return '';
  // Full paths are for Claude; a person reads the folder's name.
  return firstLine.replace(/(?:\/[^\s/:]+)+\/([^/:]+?)(:|$)/g, '“$1”$2').slice(0, 160);
}
