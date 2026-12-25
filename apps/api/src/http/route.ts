import { type Request, type RequestHandler, type Response, Router } from 'express';
import { z } from 'zod';
import { type Action, isDemo } from '@zenv/shared';
import type { Deps, RequestMeta } from '../deps.ts';
import type { Prisma } from '../generated/prisma/client.ts';
import { audit } from '../modules/audit/index.ts';
import { limitRequests } from './middleware.ts';
import { IntegrityError } from '../modules/crypto/index.ts';
import { HttpError } from './errors.ts';
import { authenticate, requireRecentPassword, type Session } from '../modules/auth/session.ts';
import { type Access, AccessDenied, authorize } from '../modules/projects/authorize.ts';

type Method = 'get' | 'post' | 'patch' | 'delete';

type Spec<Body, Params> = {
  method: Method;
  path: string;
  body?: z.ZodType<Body>;
  params?: z.ZodType<Params>;
  /** Da forma a la respuesta: lo que no esté declarado no sale. */
  response?: z.ZodType;
  status?: number;
  limits?: RequestHandler[];
  /** La demo puede usar esta ruta aunque no sea GET: no cambia nada. */
  demo?: true;
};

type Base<Body, Params> = { req: Request; res: Response; body: Body; params: Params; meta: RequestMeta };

type ProjectContext<Body, Params> = Base<Body, Params> & {
  session: Session;
  /** Transacción única para la autorización, el cambio y su auditoría. */
  tx: Prisma.TransactionClient;
  access: Access;
  /** Para efectos externos, como enviar un correo: solo si la transacción se confirma. */
  afterCommit: (effect: () => void) => void;
};

/** Límite por usuario, para rutas con sesión. En la demo, por sesión: sus visitantes comparten usuario. */
export const limitPerUser = (windowMs: number, limit: number) =>
  limitRequests({
    windowMs,
    limit,
    key: (_req, res) => {
      const { id, userId } = res.locals['session'] as Session;
      return isDemo(userId) ? id : userId;
    },
  });

const scopeParams = z.object({ p: z.uuid(), e: z.uuid().optional() });

export type RouteInfo = { method: Method; path: string; access: string };

function requestMeta(req: Request, res: Response): RequestMeta {
  const session: Session | undefined = res.locals['session'];
  // La auditoría de la demo la ven todos sus visitantes.
  const ip = session && isDemo(session.userId) ? null : (req.ip ?? null);
  return { ip, requestId: res.locals['requestId'] };
}

/** Única vía para declarar endpoints: obliga a elegir quién puede llamarlos. */
export function createRoutes(deps: Deps) {
  const router = Router();
  const routes: RouteInfo[] = [];

  function register<Body, Params>(
    spec: Spec<Body, Params>,
    access: string,
    before: RequestHandler[],
    run: (base: Base<Body, Params>) => Promise<unknown>,
  ) {
    routes.push({ method: spec.method, path: spec.path, access });
    router[spec.method](spec.path, ...before, ...(spec.limits ?? []), async (req: Request, res: Response) => {
      const result = await run({
        req,
        res,
        body: spec.body?.parse(req.body) as Body,
        params: spec.params?.parse(req.params) as Params,
        meta: requestMeta(req, res),
      });
      if (result === undefined && !spec.status) return void res.status(204).end();
      res.status(spec.status ?? 200).json(spec.response ? spec.response.parse(result) : {});
    });
  }

  const loadSession = (spec: { method: Method; demo?: true }): RequestHandler => async (req, res, next) => {
    const session = await authenticate(deps, req);
    res.locals['session'] = session;
    if (isDemo(session.userId) && spec.method !== 'get' && !spec.demo) {
      throw new HttpError(403, 'DEMO_READ_ONLY', 'La demo es de solo lectura');
    }
    next();
  };

  return {
    router,
    routes,
    /** Sin sesión. */
    open: <Body, Params>(spec: Spec<Body, Params>, handler: (ctx: Base<Body, Params>) => Promise<unknown>) =>
      register(spec, 'public', [], handler),
    /** Cualquier usuario con sesión. */
    signedIn: <Body, Params>(
      spec: Spec<Body, Params> & { reauth?: boolean },
      handler: (ctx: Base<Body, Params> & { session: Session }) => Promise<unknown>,
    ) =>
      register(spec, 'session', [loadSession(spec)], (ctx) => {
        const session: Session = ctx.res.locals['session'];
        if (spec.reauth) requireRecentPassword(session);
        return handler({ ...ctx, session });
      }),
    /** Dentro de un proyecto. La ruta empieza por /projects/:p y puede incluir /environments/:e. */
    inProject: <Body, Params>(
      spec: Spec<Body, Params> & {
        action: Action;
        /** Contraseña reciente: siempre, o solo si el entorno está protegido. */
        reauth?: 'always' | 'protected';
      },
      handler: (ctx: ProjectContext<Body, Params>) => Promise<unknown>,
    ) =>
      register(spec, spec.action, [loadSession(spec)], async (ctx) => {
        const session: Session = ctx.res.locals['session'];
        const { p, e } = scopeParams.parse(ctx.req.params);
        const effects: (() => void)[] = [];
        try {
          const result = await deps.db.$transaction(
            async (tx) => {
              const access = await authorize(tx, session.userId, p, spec.action, e);
              if (spec.reauth === 'always' || (spec.reauth === 'protected' && access.environment?.isProtected)) {
                requireRecentPassword(session);
              }
              return handler({ ...ctx, session, tx, access, afterCommit: (effect) => void effects.push(effect) });
            },
            { timeout: 15_000 },
          );
          for (const effect of effects) effect();
          return result;
        } catch (error) {
          // Fuera de la transacción: la original ya se ha revertido.
          if (error instanceof AccessDenied) {
            await audit(deps.db, {
              action: 'access.denied',
              outcome: 'DENIED',
              meta: ctx.meta,
              actorId: session.userId,
              projectId: p,
              ...(e && { environmentId: e }),
              metadata: { permission: error.action },
            });
          }
          if (error instanceof IntegrityError) {
            deps.logger.error({ requestId: ctx.meta.requestId, projectId: p }, 'fallo de integridad');
            await audit(deps.db, {
              action: 'integrity.failed', outcome: 'FAILURE', meta: ctx.meta, actorId: session.userId, projectId: p,
              ...(e && { environmentId: e }),
            });
            throw new HttpError(500, 'INTEGRITY_ERROR', 'Este dato está dañado o ha sido alterado');
          }
          throw error;
        }
      }),
  };
}

export type Routes = ReturnType<typeof createRoutes>;
