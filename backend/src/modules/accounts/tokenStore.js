const crypto = require("crypto");
const { getConnection, isRedisAvailable, isRedisEnabled } = require("../../lib/redis");

const memoryTokens = new Map();
const memoryCounters = new Map();
const takeTokenScript =
  "local value = redis.call('GET', KEYS[1]); " +
  "if value then redis.call('DEL', KEYS[1]); end; return value";

const digest = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");

const redisClient = () => {
  if (!isRedisEnabled()) return null;
  // Keep local development usable without Redis; production requires shared storage.
  if (!isRedisAvailable()) {
    if (process.env.NODE_ENV !== "production") return null;
    throw new Error("Redis is unavailable for account token storage");
  }
  const client = getConnection();
  if (!client) throw new Error("Redis account token storage is unavailable");
  return client;
};

const putToken = async (namespace, rawToken, value, ttlSeconds) => {
  const key = `quickreach:${namespace}:${digest(rawToken)}`;
  const client = redisClient();
  if (client) {
    await client.set(key, String(value), "EX", ttlSeconds);
  } else {
    memoryTokens.set(key, { value: String(value), expiresAt: Date.now() + ttlSeconds * 1000 });
  }
  return key;
};

const takeToken = async (namespace, rawToken) => {
  const key = `quickreach:${namespace}:${digest(rawToken)}`;
  const record = memoryTokens.get(key);
  if (record) {
    memoryTokens.delete(key);
    if (record.expiresAt <= Date.now()) return null;
    return record.value;
  }
  const client = redisClient();
  if (client) {
    const value = await client.eval(takeTokenScript, 1, key);
    return value ? String(value) : null;
  }
  return null;
};

const getToken = async (namespace, rawToken) => {
  const key = `quickreach:${namespace}:${digest(rawToken)}`;
  const record = memoryTokens.get(key);
  if (record && record.expiresAt > Date.now()) return record.value;
  if (record) memoryTokens.delete(key);
  const client = redisClient();
  if (client) {
    const value = await client.get(key);
    return value ? String(value) : null;
  }
  return null;
};

const checkWindowLimit = async (namespace, identity, limit, windowSeconds) => {
  const key = `quickreach:${namespace}:${digest(identity)}`;
  const client = redisClient();
  if (client) {
    const count = await client.incr(key);
    if (count === 1) await client.expire(key, windowSeconds);
    return count <= limit;
  }
  const now = Date.now();
  const record = memoryCounters.get(key);
  if (!record || record.expiresAt <= now) {
    memoryCounters.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
    return true;
  }
  record.count += 1;
  return record.count <= limit;
};

const clearMemoryAccountTokens = () => {
  memoryTokens.clear();
  memoryCounters.clear();
};

module.exports = { putToken, takeToken, getToken, checkWindowLimit, digest, clearMemoryAccountTokens };
