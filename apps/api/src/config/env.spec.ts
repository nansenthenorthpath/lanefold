import { parseEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'a-secret-that-is-long-enough',
};

describe('parseEnv', () => {
  it('fills defaults for optional variables', () => {
    const env = parseEnv(valid);
    expect(env.PORT).toBe(3000);
    expect(env.JWT_EXPIRES_IN).toBe('12h');
    expect(env.SMTP_PORT).toBe(1025);
  });

  it('refuses to start without JWT_SECRET', () => {
    expect(() => parseEnv({ ...valid, JWT_SECRET: undefined })).toThrow(/JWT_SECRET/);
  });

  it('rejects a short JWT_SECRET', () => {
    expect(() => parseEnv({ ...valid, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  it('reports every invalid variable at once', () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: 'nope', REDIS_URL: '' })).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
  });

  it('splits the CORS allowlist', () => {
    expect(parseEnv({ ...valid, CORS_ORIGINS: 'http://a.test, http://b.test' }).corsOrigins).toEqual([
      'http://a.test',
      'http://b.test',
    ]);
  });
});
