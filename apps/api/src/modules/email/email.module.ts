import { Global, Module } from '@nestjs/common';
import { ENV, Env } from '../../config/env';
import { EmailService } from './email.service';
import { EMAIL_TRANSPORT, MemoryEmailTransport, SmtpEmailTransport } from './email.transport';

@Global()
@Module({
  providers: [
    {
      provide: EMAIL_TRANSPORT,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.EMAIL_TRANSPORT === 'memory' ? new MemoryEmailTransport() : new SmtpEmailTransport(env.SMTP_URL!),
    },
    EmailService,
  ],
  exports: [EmailService, EMAIL_TRANSPORT],
})
export class EmailModule {}
