import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo-accounts';
import { DemoController } from './demo.controller';

const controller = (mode: 'true' | 'false') =>
  new DemoController({ get: () => mode } as unknown as ConfigService<Env, true>);

describe('DemoController', () => {
  it('exposes nothing when demo mode is off', () => {
    expect(controller('false').show()).toEqual({ enabled: false, password: null, accounts: [] });
  });

  it('lists one owner and one viewer with the shared password when demo mode is on', () => {
    const shown = controller('true').show();
    expect(shown.enabled).toBe(true);
    expect(shown.password).toBe(DEMO_PASSWORD);
    expect(shown.accounts.map((account) => account.role)).toEqual(DEMO_ACCOUNTS.map((account) => account.role));
    expect(new Set(shown.accounts.map((account) => account.role))).toEqual(new Set(['OWNER', 'VIEWER']));
  });
});
