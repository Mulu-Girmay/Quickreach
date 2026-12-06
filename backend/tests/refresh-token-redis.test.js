const redisData = new Map();
const redisClient = {
  set: async (key, value, _expiryMode, _ttl) => {
    redisData.set(key, value);
    return "OK";
  },
  sadd: async (key, value) => {
    redisData.set(key, new Set([...(redisData.get(key) || []), value]));
    return 1;
  },
  expire: async () => 1,
  eval: async (_script, keyCount, key, indexKey) => {
    const value = redisData.get(key);
    redisData.delete(key);
    if (keyCount > 1 && redisData.has(indexKey)) redisData.get(indexKey).delete(value);
    return value || null;
  },
};

jest.doMock("../src/lib/redis", () => ({
  getConnection: () => redisClient,
  isRedisAvailable: () => true,
  isRedisEnabled: () => true,
}));

const jwt = require("jsonwebtoken");
const {
  issueTokenPair,
  consumeRefreshToken,
} = require("../src/lib/auth");

describe("Redis refresh-token storage", () => {
  beforeEach(() => redisData.clear());

  test("stores refresh tokens in Redis and allows each token to be used once", async () => {
    const tokens = await issueTokenPair({ id: "user-123", role: "citizen" });
    const claims = jwt.decode(tokens.refreshToken);

    expect(claims.tokenType).toBe("refresh");
    expect(redisData.get(`quickreach:refresh:${claims.jti}`)).toBe("user-123");
    expect(await consumeRefreshToken(tokens.refreshToken)).toBe("user-123");
    expect(await consumeRefreshToken(tokens.refreshToken)).toBeNull();
  });
});
