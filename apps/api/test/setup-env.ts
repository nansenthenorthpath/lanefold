process.env.DATABASE_URL ??= 'postgresql://lanefold:lanefold@localhost:5432/lanefold';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.JWT_SECRET ??= 'a-secret-that-is-long-enough';
process.env.NODE_ENV ??= 'test';
process.env.RATE_LIMIT_ENABLED ??= 'false';
process.env.LOG_REQUESTS ??= 'false';
