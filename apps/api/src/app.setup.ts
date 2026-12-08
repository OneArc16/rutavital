import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';

/** HTTP-level setup shared by main.ts and the e2e tests. */
export function configureApp(app: INestApplication): void {
  app.use(cookieParser());
}
