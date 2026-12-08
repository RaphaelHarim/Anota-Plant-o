import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { updateMembershipSchema } from '@anota/domain';
import { z } from 'zod';
import { Auth, AuthContext, RequirePermission } from '../../common/decorators/auth.decorators';
import { ReqMeta, RequestMeta } from '../../common/http/request-meta';
import { UuidPipe, ZodPipe } from '../../common/pipes/zod.pipe';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermission('user.read')
  list(@Auth() auth: AuthContext) {
    return this.users.list(auth);
  }

  @Patch(':membershipId')
  @RequirePermission('user.manage')
  update(
    @Auth() auth: AuthContext,
    @Param('membershipId', UuidPipe) membershipId: string,
    @Body(new ZodPipe(updateMembershipSchema)) body: z.infer<typeof updateMembershipSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.update(auth, membershipId, body, meta);
  }

  @Post(':membershipId/sessions/revoke')
  @HttpCode(200)
  @RequirePermission('session.manage_all')
  revokeSessions(@Auth() auth: AuthContext, @Param('membershipId', UuidPipe) membershipId: string, @ReqMeta() meta: RequestMeta) {
    return this.users.revokeSessions(auth, membershipId, meta);
  }
}
