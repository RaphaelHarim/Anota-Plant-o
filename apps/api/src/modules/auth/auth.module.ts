import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { SessionResponder } from './session-responder';
import { SessionService } from './session.service';
import { TokenService } from './token.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordService, SessionService, SessionResponder, TokenService],
  exports: [AuthService, PasswordService, SessionService, SessionResponder, TokenService],
})
export class AuthModule {}
