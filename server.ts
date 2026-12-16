import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { attachUser, type AuthenticatedRequest } from './server/middleware/auth.ts';
import { createApiRouter } from './server/routes/api.ts';
import './server/services/localStore.ts';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const SUPABASE_CLIENT_PATH = path.resolve(process.cwd(), 'src', 'supabaseClient.js');
const SUPABASE_UMD_PATH = path.resolve(
  process.cwd(),
  'node_modules',
  '@supabase',
  'supabase-js',
  'dist',
  'umd',
  'supabase.js',
);

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(attachUser);

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.use('/api', createApiRouter());

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.get('/src/supabaseClient.js', (_req: Request, res: Response) => {
  res.type('application/javascript');
  res.sendFile(SUPABASE_CLIENT_PATH);
});

let cachedSupabaseEsm: string | null = null;
app.get('/vendor/supabase-js.js', (_req: Request, res: Response, next: NextFunction) => {
  try {
    if (!cachedSupabaseEsm) {
      const umdSource = fs.readFileSync(SUPABASE_UMD_PATH, 'utf8');
      cachedSupabaseEsm = `${umdSource}\nexport const createClient = supabase.createClient;\nexport default supabase;\n`;
    }
    res.type('application/javascript').send(cachedSupabaseEsm);
  } catch (err) {
    next(err);
  }
});

app.get('/', (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    res.sendFile(path.join(PUBLIC_DIR, 'login.html'));
    return;
  }
  const entryPage =
    req.user.accountStatus === 'approved' ? 'dashboard.html' : 'pending.html';
  res.sendFile(path.join(PUBLIC_DIR, entryPage));
});

app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    extensions: ['html'],
  }),
);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({ error: message });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`IUO ECE Repository server running on http://0.0.0.0:${PORT}`);
});
