// Entry point: connect to MongoDB and start the server
import dotenv from 'dotenv';
dotenv.config();
import app from './src/app.js';
import { connectDB } from './src/config/db.js';
import { assertAuthConfig } from './src/config/auth.js';

const PORT = process.env.PORT || 5000;

async function bootstrap() {
  assertAuthConfig();
  await connectDB();
  app.listen(PORT, () => {
    console.log(`API listening on http://localhost:${PORT}`);
  });
}
bootstrap();
