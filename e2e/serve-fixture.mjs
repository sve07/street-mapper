import { createServer } from 'node:http';

const ways = [
  { id: 1, name: 'Survey Street', nodes: [101, 102], points: [[50.85, 4.35], [50.854, 4.36]] },
  { id: 2, name: 'Marker Lane', nodes: [102, 103], points: [[50.854, 4.36], [50.85, 4.37]] },
];
const provider = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const query = new URLSearchParams(body).get('data');
  if (req.method !== 'POST' || !query?.includes('["name"="Test Town"]')) {
    res.writeHead(503).end();
    return;
  }
  const elements = ways.filter(({ name }) => query.includes(`["name"="${name}"]`)).map(
    ({ id, name, nodes, points }) => ({
      type: 'way', id, nodes, tags: { name },
      geometry: points.map(([lat, lon]) => ({ lat, lon })),
    }),
  );
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ elements }));
});

provider.listen(0, '127.0.0.1', async () => {
  process.env.OVERPASS_URL = `http://127.0.0.1:${provider.address().port}/api/interpreter`;
  await import('../server/index.mjs');
});
