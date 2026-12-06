import mongoose from 'mongoose';
import { env } from './env.js';

let mongoConnected = false;

export function isMongoActive() {
  return mongoConnected && mongoose.connection.readyState === 1;
}

export async function connectDatabase() {
  if (!env.mongoUri) {
    mongoConnected = false;
    return { mode: 'local-json' };
  }

  try {
    await mongoose.connect(env.mongoUri, {
      serverSelectionTimeoutMS: 5000,
    });
    mongoConnected = true;
    return { mode: 'mongodb' };
  } catch (err) {
    console.warn(`MongoDB connection failed (${err.message}); falling back to local JSON store.`);
    mongoConnected = false;
    return { mode: 'local-json' };
  }
}
