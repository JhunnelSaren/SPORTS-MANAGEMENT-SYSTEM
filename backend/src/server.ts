import { createApp } from './app.js';
import { env } from './config/env.js';

const app = createApp();

app.listen(env.port, '127.0.0.1', () => {
  console.log(`[SC-SMS Backend] Express + TypeScript listening on http://127.0.0.1:${env.port}`);
});
