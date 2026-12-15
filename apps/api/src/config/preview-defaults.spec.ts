import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../../../..');

describe('demo defaults for the e-mail code preview', () => {
  it('is on in .env.example, with a note that real deployments must turn it off', () => {
    const text = readFileSync(resolve(root, '.env.example'), 'utf8');
    expect(text).toMatch(/^MAIL_PREVIEW=true$/m);
    expect(text).toMatch(/false for any real deployment/);
  });

  it('is on by default in docker-compose.yml', () => {
    expect(readFileSync(resolve(root, 'docker-compose.yml'), 'utf8')).toMatch(/MAIL_PREVIEW: \$\{MAIL_PREVIEW:-true\}/);
  });
});
