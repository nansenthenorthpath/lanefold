import { parseEnv } from './env';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/d',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(20),
};

describe('MAIL_PREVIEW', () => {
  it('is off unless it is switched on explicitly', () => {
    expect(parseEnv(base).MAIL_PREVIEW).toBe('false');
    expect(parseEnv({ ...base, MAIL_PREVIEW: 'true' }).MAIL_PREVIEW).toBe('true');
  });

  it('rejects values that are not true or false', () => {
    expect(() => parseEnv({ ...base, MAIL_PREVIEW: 'yes' })).toThrow(/MAIL_PREVIEW/);
  });
});
