/**
 * Cria uma organização (tenant) e o convite do primeiro administrador.
 *
 *   node dist/cli/bootstrap-organization.js --name "Anota Plantão" --slug anota-plantao \
 *     --admin-email admin@empresa.com.br --project-start 2027-01-01
 *
 * Requer SYSTEM_DATABASE_URL e WEB_APP_URL. O link do convite é exibido apenas neste terminal.
 */
import { PrismaClient } from '@prisma/client';
import { parseArgs } from 'node:util';
import { bootstrapOrganization } from '../modules/bootstrap/bootstrap';

async function main() {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      slug: { type: 'string' },
      'admin-email': { type: 'string' },
      'project-start': { type: 'string' },
    },
  });
  const systemUrl = process.env.SYSTEM_DATABASE_URL;
  const webUrl = process.env.WEB_APP_URL;
  if (!systemUrl || !webUrl) throw new Error('Defina SYSTEM_DATABASE_URL e WEB_APP_URL');

  const prisma = new PrismaClient({ datasourceUrl: systemUrl });
  try {
    const result = await prisma.$transaction((tx) =>
      bootstrapOrganization(tx, {
        name: values.name ?? '',
        slug: values.slug ?? '',
        adminEmail: values['admin-email'] ?? '',
        projectStartMonth: values['project-start'] ?? '',
      }),
    );
    console.log(`Organização criada: ${result.organization.name} (${result.organization.id})`);
    console.log(`Termos comerciais v${result.terms.version} vigentes a partir de ${result.terms.effectiveFrom.toISOString().slice(0, 10)}`);
    console.log(`Convite do administrador (expira em ${result.invitation.expiresAt.toISOString()}):`);
    console.log(`  ${webUrl}/convite/${result.invitationToken}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
