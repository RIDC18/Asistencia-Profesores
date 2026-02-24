const importText = document.getElementById('import-text');
const fileInput = document.getElementById('file-input');
const importBtn = document.getElementById('import-btn');
const clearBtn = document.getElementById('clear-btn');
const statusEl = document.getElementById('status');
const statusText = document.getElementById('status-text');
const adminBody = document.getElementById('admin-body');
const adminCount = document.getElementById('admin-count');
const refreshBtn = document.getElementById('refresh-btn');

let statusTimer = null;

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
    const response = await fetch('/api/profesores/import', {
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
    await fetchList();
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

function renderList(rows) {
  adminBody.innerHTML = '';

  if (!rows.length) {
    adminCount.textContent = 'Sin profesores cargados.';
    return;
  }

  for (const row of rows) {
    const tr = document.createElement('tr');
    tr.appendChild(createCell(row.nombre));
    tr.appendChild(createCell(row.apellido));
    tr.appendChild(createCell(row.ci));
    tr.appendChild(createCell(row.presente ? 'Si' : 'No'));
    tr.appendChild(createCell(formatDate(row.updated_at)));
    adminBody.appendChild(tr);
  }
}

async function fetchList() {
  try {
    const response = await fetch('/api/profesores?limit=5000');
    if (!response.ok) throw new Error('List failed');
    const rows = await response.json();
    renderList(rows);
    adminCount.textContent = `Total: ${rows.length}`;
  } catch (err) {
    setStatus('Error al cargar la lista', 'error');
  }
}

refreshBtn.addEventListener('click', fetchList);

clearBtn.addEventListener('click', async () => {
  const confirmed = window.confirm('Seguro que deseas eliminar todos los profesores?');
  if (!confirmed) return;

  clearBtn.disabled = true;
  try {
    const response = await fetch('/api/profesores', { method: 'DELETE' });
    if (!response.ok) throw new Error('Delete failed');
    const result = await response.json();
    setStatus(`Eliminados ${result.deleted} registros.`, 'success');
    await fetchList();
  } catch (err) {
    setStatus('Error al vaciar datos.', 'error');
  } finally {
    clearBtn.disabled = false;
  }
});

fetchList();
