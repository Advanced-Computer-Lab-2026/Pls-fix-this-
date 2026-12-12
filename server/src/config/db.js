import mongoose from 'mongoose';

// A slow or unstable network often fails the first attempt and lets the next one through
const ATTEMPTS = 6;
const RETRY_AFTER_MS = 2000;
const NETWORK_ERRORS = ['MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoServerSelectionError', 'MongooseServerSelectionError'];

export async function connectDB() {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is not set');
  for (let attempt = 1; ; attempt += 1) {
    try {
      await mongoose.connect(uri, { autoIndex: true });
      console.log('MongoDB connected');
      return;
    } catch (err) {
      console.error(`MongoDB connection error (attempt ${attempt} of ${ATTEMPTS})`, err.message);
      // A wrong password or address does not fix itself, so only network errors are tried again
      if (attempt === ATTEMPTS || !NETWORK_ERRORS.includes(err.name)) process.exit(1);
      await mongoose.disconnect().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    }
  }
}
