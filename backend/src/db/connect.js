import mongoose from "mongoose";

// Connects to MongoDB. Never logs the connection string (it contains credentials).
export async function connectDB(uri) {
  if (!uri) throw new Error("MONGO_URI is not set");
  mongoose.set("strictQuery", true);
  const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  const { host, name } = conn.connection;
  if (process.env.NODE_ENV !== "test") console.log(`[db] MongoDB connected: ${name} @ ${host}`);
  return conn;
}

export async function disconnectDB() {
  await mongoose.disconnect();
}

export function dbState() {
  return ["disconnected", "connected", "connecting", "disconnecting"][mongoose.connection.readyState] || "unknown";
}
