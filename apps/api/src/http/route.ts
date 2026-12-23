import { type Request, type RequestHandler, type Response, Router } from 'express';
import type { z } from 'zod';
import type { Deps, RequestMeta } from '../deps.ts';
import { authenticate, requireRecentPassword, type Session } from '../modules/auth/session.ts';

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
};

type Base<Body, Params> = { req: Request; res: Response; body: Body; params: Params; meta: RequestMeta };

export type RouteInfo = { method: Method; path: string; access: string };

const requestMeta = (req: Request, res: Response): RequestMeta => ({
  ip: req.ip ?? null,
  requestId: res.locals['requestId'],
});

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

  const loadSession: RequestHandler = async (req, res, next) => {
    res.locals['session'] = await authenticate(deps, req);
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
      register(spec, 'session', [loadSession], (ctx) => {
        const session: Session = ctx.res.locals['session'];
        if (spec.reauth) requireRecentPassword(session);
        return handler({ ...ctx, session });
      }),
  };
}

export type Routes = ReturnType<typeof createRoutes>;
