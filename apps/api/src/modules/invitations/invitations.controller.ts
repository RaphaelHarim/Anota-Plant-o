import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { acceptInvitationSchema, createInvitationSchema, opaqueTokenSchema } from '@anota/domain';
import type { Response } from 'express';
import { z } from 'zod';
import { Auth, AuthContext, Public, RequirePermission } from '../../common/decorators/auth.decorators';
import { ReqMeta, RequestMeta } from '../../common/http/request-meta';
import { UuidPipe, ZodPipe } from '../../common/pipes/zod.pipe';
import { SessionResponder } from '../auth/session-responder';
import { InvitationsService } from './invitations.service';

const listQuery = z.object({ status: z.enum(['PENDING', 'ACCEPTED', 'REVOKED']).optional() });
const TokenPipe = new ZodPipe(opaqueTokenSchema);

@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get()
  @RequirePermission('invitation.read')
  list(@Auth() auth: AuthContext, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.invitations.list(auth, q.status);
  }

  @Post()
  @RequirePermission('invitation.create')
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(createInvitationSchema)) body: z.infer<typeof createInvitationSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.invitations.create(auth, body, meta);
  }

  @Delete(':id')
  @RequirePermission('invitation.revoke')
  revoke(@Auth() auth: AuthContext, @Param('id', UuidPipe) id: string, @ReqMeta() meta: RequestMeta) {
    return this.invitations.revoke(auth, id, meta);
  }
}

/** Rotas públicas do fluxo de aceite (o token do convite é a credencial). */
@Controller('auth/invitations')
export class PublicInvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly responder: SessionResponder,
  ) {}

  @Public()
  @Get(':token')
  inspect(@Param('token', TokenPipe) token: string, @ReqMeta() meta: RequestMeta) {
    return this.invitations.inspect(token, meta);
  }

  @Public()
  @Post(':token/accept')
  @HttpCode(200)
  async accept(
    @Param('token', TokenPipe) token: string,
    @Body(new ZodPipe(acceptInvitationSchema)) body: z.infer<typeof acceptInvitationSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.invitations.accept(token, body, meta);
    return this.responder.session(result, meta, res);
  }
}
