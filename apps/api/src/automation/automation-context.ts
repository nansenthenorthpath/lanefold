import { AsyncLocalStorage } from 'node:async_hooks';

export interface AutomationContext {
  ruleId: string | null;
  ruleName: string;
  depth: number;
}

const storage = new AsyncLocalStorage<AutomationContext>();

export const runAsAutomation = <T>(context: AutomationContext, work: () => Promise<T>): Promise<T> =>
  storage.run(context, work);

export const currentAutomation = (): AutomationContext | undefined => storage.getStore();

export const automationSource = (): string | undefined => {
  const context = storage.getStore();
  return context ? `automation: ${context.ruleName}` : undefined;
};
