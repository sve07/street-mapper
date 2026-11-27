import express from 'express';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSearch } from './search.mjs';

const app = express();
app.disable('x-powered-by');
const search = createSearch({ provider: process.env.OVERPASS_URL, fallback: process.env.OVERPASS_FALLBACK_URL });
app.get('/api/streets', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { status, body } = await search(req.query.street, req.query.locality);
  res.status(status).json(body);
});
const staticDir = process.env.APP_STATIC_DIR
  ? resolve(process.env.APP_STATIC_DIR)
  : fileURLToPath(new URL('../dist/street-mapper/browser/', import.meta.url));
app.use(express.static(staticDir));

const port = Number(process.env.PORT ?? 4200);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');
app.listen(port, '127.0.0.1', () => console.log(`Street Mapper: http://127.0.0.1:${port}`));
