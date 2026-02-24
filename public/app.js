const searchInput = document.getElementById('search');
const searchBtn = document.getElementById('search-btn');
const resultsBody = document.getElementById('results-body');
const emptyEl = document.getElementById('empty');
const statusEl = document.getElementById('status');
const statusText = document.getElementById('status-text');
const keypad = document.getElementById('keypad');

let currentQuery = '';
let debounceTimer = null;
let searchToken = 0;
let rowMap = new Map();
let updating = new Set();
let pollTimer = null;
let statusTimer = null;

const clientId = getClientId();

function getClientId() {
  const key = 'asistencia_client_id';
  let value = localStorage.getItem(key);
  if (!value) {
    value = `cli-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(key, value);
  }
  return value;
}

function setStatus(message, type) {
  clearTimeout(statusTimer);
  if (!message) {
    statusEl.classList.remove('show', 'success', 'error');
    statusText.textContent = '';
    return;
  }

  statusText.textContent = message;
  statusEl.classList.add('show');
  statusEl.classList.toggle('success', type === 'success');
  statusEl.classList.toggle('error', type === 'error');

  statusTimer = setTimeout(() => {
    statusEl.classList.remove('show', 'success', 'error');
    statusText.textContent = '';
  }, 2000);
}

function scheduleSearch() {
  const q = searchInput.value.trim();
  currentQuery = q;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => performSearch(q), 250);
}

async function performSearch(q) {
  if (!q) {
    rowMap = new Map();
    resultsBody.innerHTML = '';
    emptyEl.textContent = 'Escribe para buscar profesores.';
    emptyEl.style.display = 'block';
    return;
  }

  const token = ++searchToken;
  try {
    const response = await fetch(`api/profesores/search?q=${encodeURIComponent(q)}`);
    if (!response.ok) throw new Error('Search failed');

    const rows = await response.json();
    if (token !== searchToken) return;
    renderRows(rows);
  } catch (err) {
    setStatus('Error al buscar', 'error');
  }
}

function renderRows(rows) {
  resultsBody.innerHTML = '';
  rowMap = new Map();

  if (!rows.length) {
    emptyEl.textContent = currentQuery ? 'Sin coincidencias.' : 'Escribe para buscar profesores.';
    emptyEl.style.display = 'block';
    return;
  }

  emptyEl.style.display = 'none';

  for (const row of rows) {
    rowMap.set(row.id, row);

    const tr = document.createElement('tr');
    tr.dataset.id = row.id;

    tr.appendChild(createCell(row.nombre));
    tr.appendChild(createCell(row.apellido));
    tr.appendChild(createCell(formatCi(row.ci)));

    const presenteTd = document.createElement('td');
    presenteTd.className = 'presente-cell';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(row.presente);
    checkbox.addEventListener('change', () => togglePresente(row.id, checkbox, tr));

    const label = document.createElement('span');
    label.textContent = checkbox.checked ? 'Presente' : 'Ausente';

    checkbox.addEventListener('change', () => {
      label.textContent = checkbox.checked ? 'Presente' : 'Ausente';
    });

    presenteTd.appendChild(checkbox);
    presenteTd.appendChild(label);
    tr.appendChild(presenteTd);

    resultsBody.appendChild(tr);
  }
}

function createCell(value) {
  const td = document.createElement('td');
  td.textContent = value || '';
  return td;
}

function formatCi(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  const digits = raw.replace(/\D/g, '');
  if (!digits) return raw;
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

async function togglePresente(id, checkbox, rowEl) {
  if (updating.has(id)) return;

  const newValue = checkbox.checked;
  updating.add(id);
  rowEl.classList.add('row-updating');
  checkbox.disabled = true;

  try {
    const response = await fetch(`api/profesores/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Updated-By': clientId
      },
      body: JSON.stringify({ presente: newValue })
    });

    if (!response.ok) throw new Error('Update failed');

    const updated = await response.json();
    rowMap.set(updated.id, updated);
    applyRowUpdate(updated);
    setStatus('Guardado', 'success');
  } catch (err) {
    checkbox.checked = !newValue;
    setStatus('Error al guardar, reintentar', 'error');
  } finally {
    updating.delete(id);
    rowEl.classList.remove('row-updating');
    checkbox.disabled = false;
  }
}

function applyRowUpdate(row) {
  const tr = resultsBody.querySelector(`tr[data-id="${row.id}"]`);
  if (!tr) return;
  if (updating.has(row.id)) return;

  const checkbox = tr.querySelector('input[type="checkbox"]');
  const label = tr.querySelector('.presente-cell span');
  if (!checkbox) return;

  checkbox.checked = Boolean(row.presente);
  if (label) label.textContent = checkbox.checked ? 'Presente' : 'Ausente';
}

function setupRealtime() {
  if (!window.EventSource) {
    startPolling();
    return;
  }

  const source = new EventSource('api/stream');

  source.addEventListener('update', (event) => {
    try {
      const row = JSON.parse(event.data);
      if (!rowMap.has(row.id)) return;
      rowMap.set(row.id, row);
      applyRowUpdate(row);
    } catch (err) {
      // ignore malformed messages
    }
  });

  source.onerror = () => {
    source.close();
    startPolling();
  };
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    if (!currentQuery) return;
    performSearch(currentQuery);
  }, 4000);
}

searchInput.addEventListener('input', scheduleSearch);
searchBtn.addEventListener('click', () => performSearch(searchInput.value.trim()));

if (keypad) {
  keypad.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    const key = btn.dataset.key;
    const action = btn.dataset.action;

    if (key) {
      searchInput.value = `${searchInput.value}${key}`;
    } else if (action === 'clear') {
      searchInput.value = '';
    } else if (action === 'backspace') {
      searchInput.value = searchInput.value.slice(0, -1);
    } else {
      return;
    }

    searchInput.blur();
    scheduleSearch();
  });
}

setupRealtime();
