const { query } = require("./db");

const localCounts = new Map();
let warnedAboutLocalFallback = false;

function checkLocalLimit(key, limit) {
  if (!warnedAboutLocalFallback) {
    console.warn("Rate limit local: usando memoria.");
    warnedAboutLocalFallback = true;
  }
  const windowStart = Math.floor(Date.now() / 60000);
  const mapKey = `${windowStart}:${key}`;
  const count = (localCounts.get(mapKey) || 0) + 1;
  localCounts.set(mapKey, count);
  for (const existingKey of localCounts.keys()) {
    if (!existingKey.startsWith(`${windowStart}:`)) {
      localCounts.delete(existingKey);
    }
  }
  return count <= limit;
}

async function checkRateLimit(key, limit) {
  const hasDatabase = Boolean(process.env.POSTGRES_URL || process.env.DATABASE_URL);
  if (!hasDatabase && process.env.NODE_ENV !== "production") {
    return checkLocalLimit(key, limit);
  }
  try {
    const result = await query(
      `INSERT INTO request_limits (key,window_start,count)
       VALUES ($1,date_trunc('minute',NOW()),1)
       ON CONFLICT (key,window_start)
       DO UPDATE SET count=request_limits.count+1
       RETURNING count`,
      [key]
    );
    return Number(result.rows[0].count) <= limit;
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(`Rate limit local: PostgreSQL no disponible (${error.code || error.name}).`);
      return checkLocalLimit(key, limit);
    }
    throw error;
  }
}

function getIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) return String(forwarded).split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

module.exports = { checkRateLimit, getIp };
