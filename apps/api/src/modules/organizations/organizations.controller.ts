import { Body, Controller, Get, Module, Patch } from '@nestjs/common';
import { updateOrganizationSchema } from '@anota/domain';
import { z } from 'zod';
import { Auth, AuthContext, RequirePermission } from '../../common/decorators/auth.decorators';
import { AppError } from '../../common/errors/app-error';
import { ReqMeta, RequestMeta } from '../../common/http/request-meta';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const select = { id: true, name: true, slug: true, status: true, timezone: true, createdAt: true } as const;

function assertTimezone(tz: string | undefined) {
  if (!tz) return;
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: tz });
  } catch {
    throw AppError.validation([{ path: 'timezone', code: 'invalid_timezone', message: 'Fuso horário inválido' }]);
  }
}

@Controller('organization')
export class OrganizationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('organization.read')
  get(@Auth() auth: AuthContext) {
    return this.prisma.tenant(auth, (tx) => tx.organization.findUniqueOrThrow({ where: { id: auth.organizationId }, select }));
  }

  @Patch()
  @RequirePermission('organization.update')
  update(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(updateOrganizationSchema)) body: z.infer<typeof updateOrganizationSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    assertTimezone(body.timezone);
    return this.prisma.tenant(auth, async (tx) => {
      const before = await tx.organization.findUniqueOrThrow({ where: { id: auth.organizationId }, select });
      const after = await tx.organization.update({ where: { id: auth.organizationId }, data: body, select });
      await this.audit.record(
        tx,
        {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          action: 'organization.updated',
          entityType: 'organization',
          entityId: auth.organizationId,
          before: { name: before.name, timezone: before.timezone },
          after: { name: after.name, timezone: after.timezone },
        },
        meta,
      );
      return after;
    });
  }
}

@Module({ controllers: [OrganizationsController] })
export class OrganizationsModule {}
