/**
 * Catálogo RBAC: permissões, papéis de sistema e concessões. Idempotente.
 * Fonte da verdade: packages/domain/src/rbac.ts. Não cria dados de negócio.
 */
import { PERMISSIONS, PERMISSION_KEYS, ROLE_GRANTS, ROLE_KEYS, ROLE_LABELS } from '@anota/domain';
import type { PrismaClient } from '@prisma/client';

export async function seedCatalog(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction(async (tx) => {
    for (const key of PERMISSION_KEYS) {
      await tx.permission.upsert({ where: { key }, update: { description: PERMISSIONS[key] }, create: { key, description: PERMISSIONS[key] } });
    }
    await tx.permission.deleteMany({ where: { key: { notIn: PERMISSION_KEYS } } });
    const permissions = new Map((await tx.permission.findMany()).map((p) => [p.key, p.id]));

    for (const roleKey of ROLE_KEYS) {
      const role = await tx.role.upsert({
        where: { key: roleKey },
        update: { name: ROLE_LABELS[roleKey] },
        create: { key: roleKey, name: ROLE_LABELS[roleKey] },
      });
      const grants = Object.entries(ROLE_GRANTS[roleKey]);
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      await tx.rolePermission.createMany({
        data: grants.map(([permissionKey, scope]) => ({ roleId: role.id, permissionId: permissions.get(permissionKey)!, scope: scope! })),
      });
    }
  });
}
