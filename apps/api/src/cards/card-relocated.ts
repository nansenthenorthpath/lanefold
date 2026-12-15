const MAX_ATTEMPTS = 5;

export class CardRelocated extends Error {}

export async function retryWhileRelocated<T>(attempt: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await attempt();
    } catch (error) {
      if (!(error instanceof CardRelocated) || tries >= MAX_ATTEMPTS) throw error;
    }
  }
}
