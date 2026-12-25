import { createTransport } from 'nodemailer';
import type { Logger } from 'pino';
import type { Config } from './config.ts';

export type Mail = { to: string; subject: string; text: string };
export type Mailer = { send: (mail: Mail) => Promise<void> };

export function createMailer(config: Pick<Config, 'smtp' | 'mailFrom' | 'resendKey'>): Mailer {
  if (config.resendKey) return resendMailer(config.resendKey, config.mailFrom);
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

/** Por HTTPS: algunos proveedores, como Railway, bloquean SMTP. */
function resendMailer(key: string, from: string): Mailer {
  return {
    send: async (mail) => {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, ...mail }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw Object.assign(new Error('Resend rechazó el correo'), { code: res.status });
    },
  };
}

/** Envía sin esperar: el tiempo de respuesta no debe revelar si la cuenta existe. */
export function sendInBackground(mailer: Mailer, logger: Logger, mail: Mail) {
  // Las cuentas de la demo y las eliminadas usan este dominio, que nunca existe.
  if (mail.to.endsWith('.invalid')) return;
  mailer.send(mail).catch((error: unknown) => {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    logger.error({ code }, 'no se pudo enviar un correo');
  });
}
