# Asistencia Profesores

App web para validar asistencia presencial en una sola pantalla.

## Requisitos
- Node.js 18+

## Iniciar
1. `npm install`
2. `npm run dev`
3. Abrir `http://localhost:3000`

## Uso
- Escribe nombre/apellido (parcial) o CI (numeros) para buscar.
- Marca o desmarca el checkbox en la misma tabla.
- Cada cambio se guarda de inmediato en la base central.
- Actualizacion multiusuario via SSE, con fallback a polling.

## Importar profesores
- Abre `http://localhost:3000/admin.html`.
- Pega columnas desde Excel (nombre, apellido, CI, presente opcional) o sube un CSV/TSV.
- La busqueda de nombres ignora mayusculas/minusculas y acentos.
- En la misma pagina puedes ver la lista completa y exportar a CSV.

## Datos
- La base SQLite se crea en `data/app.db`.
- Si la base esta vacia y existe `data/seed.json`, se carga automaticamente.

## API
- `GET /api/profesores/search?q=texto`
- `PATCH /api/profesores/:id` con `{ "presente": true|false }`
- `GET /api/stream` (SSE realtime)
