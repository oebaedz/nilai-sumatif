import express from 'express';
import {createServer as createViteServer} from 'vite';
import {createApiApp} from '../server/app.js';

async function startDevServer() {
  const devApp = express();
  devApp.set('trust proxy', 1);
  devApp.use(createApiApp());

  const vite = await createViteServer({
    server: {middlewareMode: true},
    appType: 'spa',
  });
  devApp.use(vite.middlewares);

  const port = Number(process.env.PORT) || 3000;
  devApp.listen(port, '0.0.0.0', () => {
    console.log(`Dev server running at http://0.0.0.0:${port}`);
  });
}

startDevServer().catch((err) => {
  console.error('Failed to start dev server:', err);
  process.exit(1);
});
