import { createTransport } from 'nodemailer';
import type { Logger } from 'pino';
import type { Config } from './config.ts';

export type Mail = { to: string; subject: string; text: string };
export type Mailer = { send: (mail: Mail) => Promise<void> };

export function createMailer(config: Pick<Config, 'smtp' | 'mailFrom'>): Mailer {
  const { host, port, user, password, requireTls } = config.smtp;
  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: requireTls,
    ...(user && password && { auth: { user, pass: password } }),
  });
  return {
    send: async (mail) => {
      await transport.sendMail({ from: config.mailFrom, ...mail });
    },
  };
}

/** Envía sin esperar: el tiempo de respuesta no debe revelar si la cuenta existe. */
export function sendInBackground(mailer: Mailer, logger: Logger, mail: Mail) {
  mailer.send(mail).catch((error: unknown) => {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    logger.error({ code }, 'no se pudo enviar un correo');
  });
}
