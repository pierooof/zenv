import type { Logger } from 'pino';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import type { Mailer } from './mailer.ts';

export type Deps = { config: Config; db: Db; logger: Logger; mailer: Mailer };

/** Origen de una petición, para auditoría. */
export type RequestMeta = { ip: string | null; requestId: string | null };
