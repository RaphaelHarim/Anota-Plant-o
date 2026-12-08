/**
 * Sincroniza o catálogo RBAC. Executar após cada `prisma migrate deploy`, com o papel dono:
 *   DATABASE_OWNER_URL=... node dist/cli/seed-catalog.js
 */
import { PERMISSION_KEYS, ROLE_KEYS } from '@anota/domain';
import { PrismaClient } from '@prisma/client';
import { seedCatalog } from '../modules/bootstrap/catalog';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_OWNER_URL });
seedCatalog(prisma)
  .then(() => console.log(`Catálogo sincronizado: ${PERMISSION_KEYS.length} permissões, ${ROLE_KEYS.length} papéis.`))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
