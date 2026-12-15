import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const rows = await prisma.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`;
  process.stdout.write(`seed: database reachable (${rows.length}); data seeding is added with the schema\n`);
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`seed failed: ${String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
