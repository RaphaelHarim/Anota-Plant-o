import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  resetPasswordSchema,
  selectOrganizationSchema,
  switchOrganizationSchema,
} from '@anota/domain';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Auth, AuthContext, AuthenticatedOnly, Public } from '../../common/decorators/auth.decorators';
import { AppError } from '../../common/errors/app-error';
import { ReqMeta, RequestMeta } from '../../common/http/request-meta';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { AuthService } from './auth.service';
import { SessionResponder } from './session-responder';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly responder: SessionResponder,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: z.infer<typeof loginSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(body, meta);
    if (result.status === 'ORGANIZATION_SELECTION_REQUIRED') return result;
    return this.responder.session(result, meta, res);
  }

  @Public()
  @Post('select-organization')
  @HttpCode(200)
  async selectOrganization(
    @Body(new ZodPipe(selectOrganizationSchema)) body: z.infer<typeof selectOrganizationSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.selectOrganization(body.selectionToken, body.organizationId, meta);
    return this.responder.session(result, meta, res);
  }

  @AuthenticatedOnly()
  @Post('switch-organization')
  @HttpCode(200)
  async switchOrganization(
    @Auth() authCtx: AuthContext,
    @Body(new ZodPipe(switchOrganizationSchema)) body: z.infer<typeof switchOrganizationSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.switchOrganization(authCtx, body.organizationId, meta);
    return this.responder.session(result, meta, res);
  }

  /**
   * Mobile envia o refresh token no corpo (`X-Client-Type: mobile`).
   * Web usa o cookie HttpOnly e precisa do header CSRF e de uma origem permitida.
   */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Body(new ZodPipe(refreshSchema)) body: z.infer<typeof refreshSchema>,
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    let raw = body.refreshToken;
    if (!raw) raw = this.responder.readCookie(req);
    if (!raw) throw AppError.unauthenticated('SESSION_EXPIRED');

    try {
      const tokens = await this.auth.refresh(raw, meta);
      return this.responder.tokens(tokens, meta, res);
    } catch (err) {
      if (meta.clientType === 'WEB') this.responder.clearCookie(res);
      throw err;
    }
  }

  @AuthenticatedOnly()
  @Post('logout')
  @HttpCode(204)
  async logout(@Auth() authCtx: AuthContext, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(authCtx, meta);
    this.responder.clearCookie(res);
  }

  @AuthenticatedOnly()
  @Post('logout-all')
  @HttpCode(200)
  async logoutAll(@Auth() authCtx: AuthContext, @ReqMeta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.logoutAll(authCtx, meta);
    this.responder.clearCookie(res);
    return result;
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(202)
  async forgot(@Body(new ZodPipe(forgotPasswordSchema)) body: z.infer<typeof forgotPasswordSchema>, @ReqMeta() meta: RequestMeta) {
    await this.auth.forgotPassword(body.email, meta);
    return { message: 'Se o e-mail estiver cadastrado, você receberá as instruções em instantes.' };
  }

  @Public()
  @Post('password/reset')
  @HttpCode(204)
  async reset(@Body(new ZodPipe(resetPasswordSchema)) body: z.infer<typeof resetPasswordSchema>, @ReqMeta() meta: RequestMeta) {
    await this.auth.resetPassword(body.token, body.newPassword, meta);
  }
}
