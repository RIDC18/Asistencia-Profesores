const path = require('path');
const fs = require('fs');
const express = require('express');
const Database = require('better-sqlite3');
const { EventEmitter } = require('events');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Uaa123';

app.use(express.json({ limit: '10mb' }));
app.use(
  express.text({
    type: ['text/plain', 'text/csv', 'text/*', 'application/csv', 'application/vnd.ms-excel'],
    limit: '10mb'
  })
);
app.use(express.static(path.join(__dirname, 'public')));

const dataDir = path.join(__dirname, 'data');
const dbPath = path.join(dataDir, 'app.db');
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

const schema = `
  CREATE TABLE IF NOT EXISTS profesores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    apellido TEXT NOT NULL,
    ci TEXT NOT NULL UNIQUE,
    ci_normalized TEXT NOT NULL,
    presente INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    updated_by TEXT,
    full_name TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_profesores_ci ON profesores(ci);
  CREATE INDEX IF NOT EXISTS idx_profesores_ci_norm ON profesores(ci_normalized);
  CREATE INDEX IF NOT EXISTS idx_profesores_full_name ON profesores(full_name);
`;

db.exec(schema);

function removeDiacritics(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeText(value) {
  return removeDiacritics(String(value || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeCi(value) {
  return String(value || '').replace(/\D/g, '');
}

function safeString(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function stripBom(value) {
  if (typeof value !== 'string') return value;
  return value.replace(/^\uFEFF/, '');
}

function getUpdatedBy(req) {
  const fromHeader = safeString(req.header('x-updated-by') || req.header('x-user'));
  if (fromHeader) return fromHeader.slice(0, 80);
  return `ip:${req.ip}`;
}

function requireAdminPass(req, res, next) {
  const pass = safeString(req.header('x-admin-pass'));
  if (!pass || pass !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
}

function normalizeRow(row) {
  if (!row) return row;
  return {
    ...row,
    presente: Boolean(row.presente)
  };
}

const insertProfesor = db.prepare(
  `INSERT INTO profesores (nombre, apellido, ci, ci_normalized, presente, updated_at, updated_by, full_name)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
);

const upsertProfesor = db.prepare(
  `INSERT INTO profesores (nombre, apellido, ci, ci_normalized, presente, updated_at, updated_by, full_name)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(ci) DO UPDATE SET
     nombre = excluded.nombre,
     apellido = excluded.apellido,
     ci_normalized = excluded.ci_normalized,
     presente = excluded.presente,
     updated_at = excluded.updated_at,
     updated_by = excluded.updated_by,
     full_name = excluded.full_name`
);

const selectById = db.prepare(
  `SELECT id, nombre, apellido, ci, presente, updated_at, updated_by
   FROM profesores
   WHERE id = ?`
);

const updatePresente = db.prepare(
  `UPDATE profesores
   SET presente = ?, updated_at = ?, updated_by = ?
   WHERE id = ?`
);

const seedPath = path.join(dataDir, 'seed.json');
const countRow = db.prepare('SELECT COUNT(*) as count FROM profesores').get();
if (countRow.count === 0 && fs.existsSync(seedPath)) {
  const raw = stripBom(fs.readFileSync(seedPath, 'utf8'));
  let seedData = [];
  try {
    seedData = JSON.parse(raw);
  } catch (err) {
    console.warn('Seed data is not valid JSON. Skipping seed.');
  }

  if (Array.isArray(seedData) && seedData.length > 0) {
    const now = new Date().toISOString();
    const insertMany = db.transaction((rows) => {
      for (const row of rows) {
        const nombre = safeString(row.nombre);
        const apellido = safeString(row.apellido);
        const ci = safeString(row.ci);
        if (!nombre || !apellido || !ci) continue;
        const ciNorm = normalizeCi(ci);
        const fullName = normalizeText(`${nombre} ${apellido}`);
        const presente = row.presente ? 1 : 0;
        insertProfesor.run(nombre, apellido, ci, ciNorm, presente, now, 'seed', fullName);
      }
    });

    try {
      insertMany(seedData);
      console.log(`Seeded ${seedData.length} profesores.`);
    } catch (err) {
      console.warn('Seed failed:', err.message);
    }
  }
}

function refreshNormalizedFields() {
  const rows = db
    .prepare('SELECT id, nombre, apellido, ci FROM profesores')
    .all();
  if (!rows.length) return;
  const updateNorm = db.prepare(
    'UPDATE profesores SET ci_normalized = ?, full_name = ? WHERE id = ?'
  );
  const tx = db.transaction((items) => {
    for (const row of items) {
      const ciNorm = normalizeCi(row.ci);
      const fullName = normalizeText(`${row.nombre} ${row.apellido}`);
      updateNorm.run(ciNorm, fullName, row.id);
    }
  });
  tx(rows);
}

refreshNormalizedFields();

const updates = new EventEmitter();

function toCsvValue(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

app.get('/api/profesores', (req, res) => {
  const limit = Math.min(Number.parseInt(req.query.limit, 10) || 1000, 10000);
  const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);

  const rows = db
    .prepare(
      `SELECT id, nombre, apellido, ci, presente, updated_at, updated_by
       FROM profesores
       ORDER BY apellido, nombre
       LIMIT ? OFFSET ?`
    )
    .all(limit, offset)
    .map(normalizeRow);

  return res.json(rows);
});

app.get('/api/profesores/export', requireAdminPass, (req, res) => {
  const rows = db
    .prepare(
      `SELECT nombre, apellido, ci, presente, updated_at, updated_by
       FROM profesores
       ORDER BY apellido, nombre`
    )
    .all()
    .map(normalizeRow);

  const header = ['nombre', 'apellido', 'ci', 'presente', 'updated_at', 'updated_by'];
  const lines = [header.join(',')];

  for (const row of rows) {
    const line = [
      toCsvValue(row.nombre),
      toCsvValue(row.apellido),
      toCsvValue(row.ci),
      toCsvValue(row.presente ? 1 : 0),
      toCsvValue(row.updated_at),
      toCsvValue(row.updated_by || '')
    ].join(',');
    lines.push(line);
  }

  const csv = lines.join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="profesores.csv"');
  return res.send(csv);
});

app.delete('/api/profesores', requireAdminPass, (req, res) => {
  const info = db.prepare('DELETE FROM profesores').run();
  return res.json({ deleted: info.changes || 0 });
});

app.post('/api/profesores/delete', requireAdminPass, (req, res) => {
  const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids : [];
  const uniqueIds = Array.from(
    new Set(
      ids
        .map((value) => Number.parseInt(value, 10))
        .filter((value) => Number.isInteger(value))
    )
  );

  if (uniqueIds.length === 0) {
    return res.status(400).json({ error: 'No ids provided' });
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  const stmt = db.prepare(`DELETE FROM profesores WHERE id IN (${placeholders})`);
  const info = stmt.run(...uniqueIds);
  return res.json({ deleted: info.changes || 0 });
});

app.get('/api/profesores/search', (req, res) => {
  const q = safeString(req.query.q || '');
  if (!q) return res.json([]);

  const qDigits = normalizeCi(q);
  const qNorm = normalizeText(q);
  const hasDigits = qDigits.length > 0;
  const hasLetters = /[a-z]/.test(qNorm);

  let rows = [];

  if (!hasLetters && hasDigits) {
    rows = db
      .prepare(
        `SELECT id, nombre, apellido, ci, presente, updated_at, updated_by
         FROM profesores
         WHERE ci_normalized = ? OR ci_normalized LIKE ?
         ORDER BY (ci_normalized = ?) DESC, apellido, nombre
         LIMIT 50`
      )
      .all(qDigits, `%${qDigits}%`, qDigits);
  } else {
    const qLike = `%${qNorm}%`;

    rows = db
      .prepare(
        `SELECT id, nombre, apellido, ci, presente, updated_at, updated_by
         FROM profesores
         WHERE full_name LIKE ?
         ORDER BY apellido, nombre
         LIMIT 50`
      )
      .all(qLike);
  }

  return res.json(rows.map(normalizeRow));
});

app.patch('/api/profesores/:id', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Invalid id' });
  }

  const presente = req.body && typeof req.body.presente === 'boolean' ? req.body.presente : null;
  if (presente === null) {
    return res.status(400).json({ error: 'presente must be boolean' });
  }

  const updatedAt = new Date().toISOString();
  const updatedBy = getUpdatedBy(req);

  updatePresente.run(presente ? 1 : 0, updatedAt, updatedBy, id);

  const row = selectById.get(id);
  if (!row) return res.status(404).json({ error: 'Not found' });

  const normalized = normalizeRow(row);
  updates.emit('update', normalized);
  return res.json(normalized);
});

function parsePresente(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const raw = normalizeText(value);
  if (!raw) return 0;
  if (['1', 'si', 'true', 'x', 'presente', 'ok'].includes(raw)) return 1;
  return 0;
}

function parseImportText(text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) return [];

  let delimiter = ',';
  const firstLine = lines[0];
  if (firstLine.includes('\t')) delimiter = '\t';
  else if (firstLine.includes(';')) delimiter = ';';
  else if (!firstLine.includes(',') && firstLine.includes('|')) delimiter = '|';

  const rows = [];
  for (const line of lines) {
    const parts = line.split(delimiter).map((part) => part.trim());
    if (parts.length < 3) continue;

    const headerCheck = parts.map((part) => normalizeText(part));
    const looksLikeHeader =
      headerCheck.includes('nombre') ||
      headerCheck.includes('apellido') ||
      headerCheck.includes('ci');
    if (looksLikeHeader) continue;

    const [nombre, apellido, ci, presenteRaw] = parts;
    rows.push({
      nombre,
      apellido,
      ci,
      presente: parsePresente(presenteRaw)
    });
  }

  return rows;
}

function parseImportPayload(body) {
  if (Array.isArray(body)) return body;
  if (typeof body === 'object' && body && Array.isArray(body.items)) return body.items;
  if (typeof body === 'string') {
    const raw = stripBom(body).trim();
    if (!raw) return [];
    if ((raw.startsWith('[') && raw.endsWith(']')) || (raw.startsWith('{') && raw.endsWith('}'))) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
        if (parsed && Array.isArray(parsed.items)) return parsed.items;
      } catch (err) {
        return parseImportText(raw);
      }
    }
    return parseImportText(raw);
  }
  return [];
}

app.post('/api/profesores/import', (req, res) => {
  const payload = parseImportPayload(req.body);
  if (!Array.isArray(payload) || payload.length === 0) {
    return res.status(400).json({ error: 'No data to import' });
  }

  const updatedBy = getUpdatedBy(req);
  const now = new Date().toISOString();
  let imported = 0;
  let skipped = 0;

  const cleaned = [];
  for (const row of payload) {
    const nombre = safeString(row.nombre);
    const apellido = safeString(row.apellido);
    const ci = safeString(row.ci);
    if (!nombre || !apellido || !ci) {
      skipped += 1;
      continue;
    }
    const ciNorm = normalizeCi(ci);
    if (!ciNorm) {
      skipped += 1;
      continue;
    }

    const presente = parsePresente(row.presente);
    const fullName = normalizeText(`${nombre} ${apellido}`);
    cleaned.push([nombre, apellido, ci, ciNorm, presente, now, updatedBy, fullName]);
  }

  const tx = db.transaction((rows) => {
    for (const row of rows) {
      upsertProfesor.run(...row);
      imported += 1;
    }
  });

  try {
    tx(cleaned);
  } catch (err) {
    return res.status(500).json({ error: 'Import failed', detail: err.message });
  }

  return res.json({ imported, skipped, total: payload.length });
});

app.get('/api/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  res.write('retry: 3000\n\n');

  const onUpdate = (row) => {
    res.write(`event: update\n`);
    res.write(`data: ${JSON.stringify(row)}\n\n`);
  };

  updates.on('update', onUpdate);

  const keepAlive = setInterval(() => {
    res.write(': keep-alive\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    updates.off('update', onUpdate);
  });
});

app.listen(PORT, () => {
  console.log(`Asistencia app running on http://localhost:${PORT}`);
});
