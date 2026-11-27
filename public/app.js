import { starter, prompt, parseBook } from './book.js';

const el = id => document.getElementById(id);
const make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const editor = el('sql');
const engine = el('engine');
const books = [starter];
try {
  for (const book of JSON.parse(localStorage.getItem('fieldbook-books') || '[]')) {
    books.push(parseBook(JSON.stringify(book)));
  }
} catch { /* A bad saved book should not prevent startup. */ }
let chapter = 0;
let previous;
let busy = false;
const defaultSQL = editor.value;
function readDraft() {
  try { return localStorage.getItem(`fieldbook-draft-${engine.value}`) ?? defaultSQL; }
  catch { return defaultSQL; }
}
function saveDraft() {
  try { localStorage.setItem(`fieldbook-draft-${engine.value}`, editor.value); }
  catch { /* The editor still works if storage is unavailable. */ }
}
function writeDraft(sql) { editor.value = sql; saveDraft(); }
editor.value = readDraft();
editor.oninput = saveDraft;

function renderBooks(index = 0) {
  el('books').replaceChildren(...books.map(book => make('option', book.title)));
  el('books').selectedIndex = index;
  renderLesson();
}
function currentBook() { return books[el('books').selectedIndex]; }
function example() {
  const { sql } = currentBook().lessons[chapter];
  return typeof sql === 'string' ? sql : sql?.[engine.value];
}
function renderLesson() {
  const book = currentBook();
  const lesson = book.lessons[chapter];
  el('book-title').textContent = book.title;
  el('chapter-title').textContent = lesson.title;
  el('lesson-body').replaceChildren(...lesson.body.split(/\n\s*\n/).map(text => make('p', text)));
  el('example').disabled = !example();
  el('chapters').replaceChildren(...book.lessons.map(({ title }, index) => {
    const button = make('button', title);
    if (index === chapter) button.setAttribute('aria-current', 'step');
    button.onclick = () => { chapter = index; renderLesson(); };
    return button;
  }));
}
async function api(action, sql) {
  const reply = await fetch('/api', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ engine: engine.value, action, sql })
  });
  const payload = await reply.json();
  if (!reply.ok) throw new Error(payload.error);
  return payload;
}
async function task(fn) {
  if (busy) return;
  busy = true;
  const controls = ['engine', 'run', 'refresh', 'seed'].map(el);
  controls.forEach(control => { control.disabled = true; });
  try { await fn(); }
  finally {
    busy = false;
    controls.forEach(control => { control.disabled = false; });
  }
}
async function schema() {
  el('tables').replaceChildren();
  el('schema-status').textContent = 'Checking database…';
  try {
    const { data } = await api('schema');
    el('schema-status').textContent = data.length ? '' : 'No tables yet.';
    for (const [name, type] of data) {
      const item = document.createElement('li');
      const button = make('button', name);
      button.title = `${type} · preview up to 100 rows`;
      button.onclick = () => {
        if (busy) return;
        const quote = engine.value === 'mariadb' ? '`' : '"';
        writeDraft(`SELECT * FROM ${quote}${name.replaceAll(quote, quote.repeat(2))}${quote} LIMIT 100;`);
        run();
      };
      item.append(button);
      el('tables').append(item);
    }
  } catch (error) { el('schema-status').textContent = error.message; }
}
function display(value) {
  if (value === null) return 'NULL';
  if (Array.isArray(value) || typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
function renderResult(data) {
  previous = data.columns.length ? data : undefined;
  el('csv').disabled = !previous;
  const output = el('output');
  if (!previous) {
    output.replaceChildren(make('p', data.changes == null ? 'Statement completed.' : `Rows affected: ${data.changes}`));
    return;
  }
  const table = document.createElement('table');
  table.createTHead().insertRow().append(...data.columns.map(name => make('th', name)));
  const body = table.createTBody();
  for (const row of data.rows) {
    body.insertRow().append(...row.map(value => {
      const cell = make('td', display(value));
      if (value === null) cell.className = 'null';
      return cell;
    }));
  }
  output.replaceChildren(table);
  if (!data.rows.length) output.append(make('p', 'No rows matched.'));
}
function run() {
  return task(async () => {
    el('status').textContent = 'Running…';
    try {
      const { data, ms } = await api('query', editor.value);
      renderResult(data);
      el('status').textContent = `${data.columns.length ? `${data.rows.length}${data.truncated ? '+' : ''} rows · ` : ''}${ms} ms`;
      if (!data.columns.length) await schema();
    } catch (error) {
      previous = undefined;
      el('csv').disabled = true;
      el('output').replaceChildren(make('pre', error.message));
      el('status').textContent = 'Query failed.';
    }
  });
}
el('csv').onclick = () => {
  const field = value => {
    let text = value === null ? '' : display(value);
    if (typeof value === 'string' && (/^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text))) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const csv = [previous.columns, ...previous.rows].map(row => row.map(field).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${engine.value}-results.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
el('run').onclick = run;
editor.onkeydown = event => {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); run(); }
};
el('books').onchange = () => { chapter = 0; renderLesson(); };
el('example').onclick = () => { writeDraft(example()); editor.focus(); };
el('refresh').onclick = () => task(schema);
engine.onchange = () => {
  editor.value = readDraft();
  previous = undefined;
  el('csv').disabled = true;
  el('output').replaceChildren(make('p', 'Run a query on this engine to see its results here.'));
  el('status').textContent = 'Ready.';
  renderLesson();
  task(schema);
};
el('seed').onclick = () => task(async () => {
  el('status').textContent = 'Loading sample…';
  try {
    await api('seed');
    el('status').textContent = 'Library sample loaded.';
    await schema();
  } catch (error) { el('status').textContent = error.message; }
});

function dialog(mode) {
  const copying = mode === 'copy';
  const textarea = el('book-text');
  el('dialog-title').textContent = copying ? 'Make your own fieldbook' : 'Import a fieldbook';
  el('dialog-help').textContent = copying ? 'Copy this prompt, fill in the brackets, and give it to your AI. Import the JSON it returns.' : 'Choose a JSON file or paste the text below. Lesson examples never run automatically.';
  el('dialog-status').textContent = '';
  el('file').hidden = copying;
  el('file').value = '';
  textarea.readOnly = copying;
  textarea.value = copying ? prompt : '';
  const button = el('dialog-action');
  button.textContent = copying ? 'Copy prompt' : 'Import book';
  button.onclick = async () => {
    try {
      if (copying) {
        textarea.select();
        await navigator.clipboard.writeText(prompt);
        el('dialog-status').textContent = 'Copied.';
      } else {
        const book = parseBook(textarea.value);
        localStorage.setItem('fieldbook-books', JSON.stringify([...books.slice(1), book]));
        books.push(book);
        chapter = 0;
        renderBooks(books.length - 1);
        el('dialog').close();
      }
    } catch (error) {
      el('dialog-status').textContent = copying ? 'Prompt selected. Use your keyboard to copy it.' : error.message;
    }
  };
  el('dialog').showModal();
}
el('file').onchange = async () => {
  const file = el('file').files[0];
  if (!file) return;
  try {
    if (file.size > 262144) throw new Error('Books must be under 256 KB.');
    el('book-text').value = await file.text();
    el('dialog-status').textContent = '';
  } catch (error) { el('dialog-status').textContent = error.message; }
};
el('prompt').onclick = () => dialog('copy');
el('import').onclick = () => dialog('import');
renderBooks();
task(schema);
