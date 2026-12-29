import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  log:
    process.env.NODE_ENV === 'development'
      ? [{ emit: 'event', level: 'query' }, { emit: 'event', level: 'error' }]
      : [{ emit: 'event', level: 'error' }],
  errorFormat: 'minimal',
});

if (process.env.NODE_ENV === 'development') {
  prisma.$on('query', (e) => {
    console.warn(`[Prisma] ${e.duration}ms`);
  });
}

prisma.$on('error', (e) => {
  console.error('[Prisma Error]', e.target);
});

export default prisma;
