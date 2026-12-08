/**
 * Dados de DEMONSTRAÇÃO — somente desenvolvimento/homologação. Todos os dados são fictícios.
 * Cria a organização "Demo Plantão" e um usuário por perfil com a senha informada em DEMO_PASSWORD.
 */
import { DEFAULT_COMMERCIAL_TERMS, ROLE_KEYS, type RoleKey } from '@anota/domain';
import { hash } from '@node-rs/argon2';
import { PrismaClient } from '@prisma/client';
import { insertTermsVersion } from "../src/modules/commercial-terms/commercial-terms.controller";

const DEMO_USERS: Record<RoleKey, { email: string; name: string }> = {
  ADMIN: { email: 'admin@demo.anotaplantao.local', name: 'Admin Demo' },
  MANAGER: { email: 'gestor@demo.anotaplantao.local', name: 'Gestor Demo' },
  CLIENT: { email: 'cliente@demo.anotaplantao.local', name: 'Cliente Demo' },
  INFLUENCER: { email: 'creator01@demo.anotaplantao.local', name: 'Creator Demo 01' },
};

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('seed-demo é proibido em produção');
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 10) throw new Error('Defina DEMO_PASSWORD (mínimo 10 caracteres)');
  const prisma = new PrismaClient({ datasourceUrl: process.env.SYSTEM_DATABASE_URL });
  try {
    await prisma.$transaction(async (tx) => {
      if (await tx.organization.findUnique({ where: { slug: 'demo-plantao' } })) {
        console.log('Organização demo já existe — nada a fazer.');
        return;
      }
      const org = await tx.organization.create({ data: { name: 'Demo Plantão (fictícia)', slug: 'demo-plantao' } });
      const start = `${new Date().toISOString().slice(0, 7)}-01`;
      await insertTermsVersion(tx, org.id, { ...DEFAULT_COMMERCIAL_TERMS, effectiveFrom: start, projectStartMonth: start, notes: 'Dados fictícios de demonstração' }, null);
      const passwordHash = await hash(password);
      for (const key of ROLE_KEYS) {
        const role = await tx.role.findUniqueOrThrow({ where: { key } });
        const user = await tx.user.upsert({
          where: { email: DEMO_USERS[key].email },
          update: {},
          create: { ...DEMO_USERS[key], passwordHash, emailVerifiedAt: new Date() },
        });
        await tx.membership.create({ data: { organizationId: org.id, userId: user.id, roleId: role.id } });
      }
      console.log('Organização demo criada. Usuários:', Object.values(DEMO_USERS).map((u) => u.email).join(', '));
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
