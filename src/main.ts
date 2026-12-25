import { createApp } from './app.js';
import { Config } from './config.js';

const config = Config.parse(process.env);
const app = await createApp(config);
await app.listen(config.PORT, '0.0.0.0');
