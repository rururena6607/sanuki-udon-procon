/**
 * @udon/server エントリポイント。app を listen するだけ。
 */
import { createApp } from './app.js';

const PORT = Number(process.env.PORT ?? 8080);
const app = createApp();

app.listen(PORT, () => {
  console.log(`[udon-server] listening on http://localhost:${PORT}`);
  console.log('[udon-server] health: GET /api/health');
});
