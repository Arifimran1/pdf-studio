// Counts unique visitors (today and all time) in Upstash Redis.
// Each browser sends a random ID; no names, IP addresses or file details are stored.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const TIME_ZONE = 'Asia/Dhaka'; // "today" starts at midnight here

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'Counter database is not connected' });

  let id;
  try { id = req.body?.id; } catch { /* invalid JSON */ }
  if (typeof id !== 'string' || !/^[\w-]{16,64}$/.test(id)) return res.status(400).json({ error: 'Bad id' });

  const day = 'pdf-studio:visitors:' + new Date().toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
  const all = 'pdf-studio:visitors:all';
  try {
    const r = await fetch(URL_ + '/pipeline', {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([
        ['PFADD', day, id], ['PFADD', all, id],
        ['EXPIRE', day, 172800],
        ['PFCOUNT', day], ['PFCOUNT', all],
      ]),
    });
    const out = await r.json();
    if (!r.ok || out.some(x => x.error)) throw new Error(JSON.stringify(out));
    return res.status(200).json({ today: out[3].result, total: out[4].result });
  } catch (err) {
    console.error('visits', err);
    return res.status(502).json({ error: 'Counter unavailable' });
  }
}
