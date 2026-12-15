import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { GenericContainer, StartedTestContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

let container: StartedTestContainer | undefined;

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const repoRoot = resolve(__dirname, '../../..');
  const image = await GenericContainer.fromDockerfile(repoRoot, 'docker/postgres.Dockerfile').build(
    'lanefold-test-db:latest',
    { deleteOnExit: false },
  );
  container = await image
    .withEnvironment({ POSTGRES_USER: 'lanefold', POSTGRES_PASSWORD: 'lanefold', POSTGRES_DB: 'lanefold' })
    .withExposedPorts(5432)
    .withCommand(['postgres', '-c', 'fsync=off', '-c', 'max_connections=200'])
    .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
    .start();

  const url = `postgresql://lanefold:lanefold@${container.getHost()}:${container.getMappedPort(5432)}/lanefold`;
  execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], {
    cwd: resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
  project.provide('databaseUrl', url);

  return async () => {
    await container?.stop();
  };
}
