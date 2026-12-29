import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

// Prisma 7: the CLI (migrate, studio, generate) reads the connection URL here, not from schema.prisma
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'node prisma/seed.js' },
  datasource: { url: env('DATABASE_URL') },
});
