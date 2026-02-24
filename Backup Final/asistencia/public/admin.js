const importText = document.getElementById('import-text');
const fileInput = document.getElementById('file-input');
const importBtn = document.getElementById('import-btn');
const exportBtn = document.getElementById('export-btn');
const deleteSelectedBtn = document.getElementById('delete-selected-btn');
const clearBtn = document.getElementById('clear-btn');
const statusEl = document.getElementById('status');
const statusText = document.getElementById('status-text');
const adminBody = document.getElementById('admin-body');
const adminCount = document.getElementById('admin-count');
const refreshBtn = document.getElementById('refresh-btn');
const selectAll = document.getElementById('select-all');
const adminSearch = document.getElementById('admin-search');

let statusTimer = null;
let currentRowsCount = 0;
const selectedIds = new Set();
let searchTimer = null;
let lastQuery = '';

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
  }, 2500);
}

function requestAdminPass() {
  return window.prompt('Ingresa la contraseña para continuar:');
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files && fileInput.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    importText.value = String(reader.result || '').trim();
  };
  reader.readAsText(file);
});

importBtn.addEventListener('click', async () => {
  const payload = importText.value.trim();
  if (!payload) {
    setStatus('Ingresa datos para importar', 'error');
    return;
  }

  importBtn.disabled = true;
  try {
    const response = await fetch('api/profesores/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'X-Updated-By': getClientId()
      },
      body: payload
    });

    if (!response.ok) throw new Error('Import failed');

    const result = await response.json();
    setStatus(
      `Importados ${result.imported}. Omitidos ${result.skipped}.`,
      'success'
    );
    await refreshAdminView();
  } catch (err) {
    setStatus('Error al importar. Reintenta.', 'error');
  } finally {
    importBtn.disabled = false;
  }
});

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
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

function renderList(rows) {
  adminBody.innerHTML = '';
  selectedIds.clear();
  currentRowsCount = rows.length;

  if (!rows.length) {
    adminCount.textContent = lastQuery ? 'Sin coincidencias.' : 'Sin profesores cargados.';
    updateSelectionUi();
    return;
  }

  for (const row of rows) {
    const tr = document.createElement('tr');
    const selectTd = document.createElement('td');
    selectTd.className = 'select-cell';

    const selectInput = document.createElement('input');
    selectInput.type = 'checkbox';
    selectInput.className = 'row-select';
    selectInput.dataset.id = row.id;
    selectInput.addEventListener('change', () => {
      const id = Number.parseInt(selectInput.dataset.id, 10);
      if (!Number.isInteger(id)) return;
      if (selectInput.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      updateSelectionUi();
    });

    selectTd.appendChild(selectInput);
    tr.appendChild(selectTd);
    tr.appendChild(createCell(row.nombre));
    tr.appendChild(createCell(row.apellido));
    tr.appendChild(createCell(formatCi(row.ci)));
    tr.appendChild(createCell(row.presente ? 'Si' : 'No'));
    tr.appendChild(createCell(formatDate(row.updated_at)));
    adminBody.appendChild(tr);
  }

  updateSelectionUi();
}

async function fetchList() {
  try {
    const response = await fetch('api/profesores?limit=5000');
    if (!response.ok) throw new Error('List failed');
    const rows = await response.json();
    renderList(rows);
    adminCount.textContent = `Total: ${rows.length}`;
  } catch (err) {
    setStatus('Error al cargar la lista', 'error');
    currentRowsCount = 0;
    selectedIds.clear();
    updateSelectionUi();
  }
}

async function runSearch(query) {
  const q = query.trim();
  lastQuery = q;
  if (!q) {
    await fetchList();
    return;
  }

  try {
    const response = await fetch(`api/profesores/search?q=${encodeURIComponent(q)}`);
    if (!response.ok) throw new Error('Search failed');
    const rows = await response.json();
    renderList(rows);
    adminCount.textContent = `Coincidencias: ${rows.length}`;
  } catch (err) {
    setStatus('Error al buscar', 'error');
  }
}

function scheduleSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => runSearch(adminSearch.value), 250);
}

function refreshAdminView() {
  return runSearch(adminSearch.value || '');
}

adminSearch.addEventListener('input', scheduleSearch);
refreshBtn.addEventListener('click', refreshAdminView);

function updateSelectionUi() {
  deleteSelectedBtn.disabled = selectedIds.size === 0;
  if (!selectAll) return;
  if (currentRowsCount === 0) {
    selectAll.checked = false;
    selectAll.indeterminate = false;
    selectAll.disabled = true;
    return;
  }
  selectAll.disabled = false;
  selectAll.checked = selectedIds.size === currentRowsCount;
  selectAll.indeterminate =
    selectedIds.size > 0 && selectedIds.size < currentRowsCount;
}

selectAll.addEventListener('change', () => {
  const checked = selectAll.checked;
  selectedIds.clear();
  const inputs = adminBody.querySelectorAll('input.row-select');
  inputs.forEach((input) => {
    input.checked = checked;
    if (checked) {
      const id = Number.parseInt(input.dataset.id, 10);
      if (Number.isInteger(id)) selectedIds.add(id);
    }
  });
  updateSelectionUi();
});

deleteSelectedBtn.addEventListener('click', async () => {
  if (selectedIds.size === 0) return;
  const confirmed = window.confirm(
    `Seguro que deseas eliminar ${selectedIds.size} registros?`
  );
  if (!confirmed) return;

  const pass = requestAdminPass();
  if (!pass) return;

  deleteSelectedBtn.disabled = true;
  try {
    const response = await fetch('api/profesores/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pass': pass },
      body: JSON.stringify({ ids: Array.from(selectedIds) })
    });
    if (response.status === 401) {
      setStatus('Contraseña incorrecta.', 'error');
      return;
    }
    if (!response.ok) throw new Error('Delete failed');
    const result = await response.json();
    setStatus(`Eliminados ${result.deleted} registros.`, 'success');
    await refreshAdminView();
  } catch (err) {
    setStatus('Error al eliminar seleccionados.', 'error');
  } finally {
    deleteSelectedBtn.disabled = false;
  }
});

clearBtn.addEventListener('click', async () => {
  const confirmed = window.confirm('Seguro que deseas eliminar todos los profesores?');
  if (!confirmed) return;

  const pass = requestAdminPass();
  if (!pass) return;

  clearBtn.disabled = true;
  try {
    const response = await fetch('api/profesores', {
      method: 'DELETE',
      headers: { 'X-Admin-Pass': pass }
    });
    if (response.status === 401) {
      setStatus('Contraseña incorrecta.', 'error');
      return;
    }
    if (!response.ok) throw new Error('Delete failed');
    const result = await response.json();
    setStatus(`Eliminados ${result.deleted} registros.`, 'success');
    await refreshAdminView();
  } catch (err) {
    setStatus('Error al vaciar datos.', 'error');
  } finally {
    clearBtn.disabled = false;
  }
});

exportBtn.addEventListener('click', async () => {
  const pass = requestAdminPass();
  if (!pass) return;

  exportBtn.disabled = true;
  try {
    const response = await fetch('api/profesores/export', {
      headers: { 'X-Admin-Pass': pass }
    });
    if (response.status === 401) {
      setStatus('Contraseña incorrecta.', 'error');
      return;
    }
    if (!response.ok) throw new Error('Export failed');

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'profesores.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    setStatus('Error al exportar.', 'error');
  } finally {
    exportBtn.disabled = false;
  }
});

refreshAdminView();
