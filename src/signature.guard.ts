import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { CONFIG, type Config } from './config.js';

/** `body` is unset when the request has neither a body nor a content type. */
type RawRequest = { body?: Buffer; headers: Record<string, string> };

@Injectable()
export class SignatureGuard implements CanActivate {
  private readonly logger = new Logger(SignatureGuard.name);

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  canActivate(context: ExecutionContext): boolean {
    const { body = '', headers } = context.switchToHttp().getRequest<RawRequest>();
    const digest = createHmac('sha256', this.config.WEBHOOK_SECRET).update(body).digest('hex');

    // Compared as text: decoding the header as hex would accept capitals and ignore trailing garbage.
    const expected = Buffer.from(digest);
    const received = Buffer.from(headers['x-signature'] ?? '');
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      this.logger.warn('signature rejected');
      throw new UnauthorizedException('Invalid signature');
    }
    return true;
  }
}
