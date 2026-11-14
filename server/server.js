// Entry point: connect to MongoDB and start the server
import dotenv from 'dotenv';
dotenv.config();
import app from './src/app.js';
import { connectDB } from './src/config/db.js';
import { assertAuthConfig } from './src/config/auth.js';
import { startScheduledJobs, DAY } from './src/shared/services/scheduler.service.js';
import { probationWarningJob } from './src/modules/probation-warnings/probation-warnings.service.js';

const PORT = process.env.PORT || 5000;

async function bootstrap() {
  assertAuthConfig();
  // Behind a proxy (Cloudflare, Render) the client's address arrives in X-Forwarded-For, and the rate
  // limits need it. TRUST_PROXY is the number of proxies in front of the app.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
  await connectDB();
  app.listen(PORT, () => {
    console.log(`API listening on http://localhost:${PORT}`);
  });
  // Daily jobs (req 118 probation warnings; req 121 reminders join here)
  startScheduledJobs([{ name: 'probation-warnings', everyMs: DAY, run: probationWarningJob }]);
}
bootstrap();
