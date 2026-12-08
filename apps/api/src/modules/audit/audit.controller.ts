import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { paginationSchema } from '@anota/domain';
import { Auth, AuthContext, RequirePermission } from '../../common/decorators/auth.decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';

const querySchema = paginationSchema.extend({
  cursor: z.uuid().optional(),
  entityType: z.string().max(60).optional(),
  action: z.string().max(80).optional(),
});

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermission('audit.read')
  async list(@Auth() auth: AuthContext, @Query(new ZodPipe(querySchema)) q: z.infer<typeof querySchema>) {
    const rows = await this.prisma.tenant(auth, (tx) =>
      tx.auditLog.findMany({
        where: { organizationId: auth.organizationId, entityType: q.entityType, action: q.action },
        orderBy: { id: 'desc' },
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
        select: {
          id: true,
          actorUserId: true,
          action: true,
          entityType: true,
          entityId: true,
          before: true,
          after: true,
          metadata: true,
          requestId: true,
          occurredAt: true,
        },
      }),
    );
    const hasMore = rows.length > q.limit;
    const data = hasMore ? rows.slice(0, q.limit) : rows;
    return { data, nextCursor: hasMore ? data[data.length - 1]!.id : null };
  }
}
