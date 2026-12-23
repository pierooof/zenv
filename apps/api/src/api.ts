import type { Deps } from './deps.ts';
import { createRoutes } from './http/route.ts';
import { authRoutes, createPasswordLimits } from './modules/auth/index.ts';
import { auditRoutes } from './modules/audit/routes.ts';
import { environmentRoutes } from './modules/environments/index.ts';
import { memberRoutes, projectRoutes } from './modules/projects/index.ts';
import { transferRoutes } from './modules/transfer/index.ts';
import { copyRoutes } from './modules/variables/copy.ts';
import { variableRoutes } from './modules/variables/index.ts';
import { userRoutes } from './modules/users/index.ts';

export function createApi(deps: Deps) {
  const routes = createRoutes(deps);
  const passwordLimits = createPasswordLimits();
  authRoutes(deps, routes, passwordLimits);
  userRoutes(deps, routes, passwordLimits);
  projectRoutes(deps, routes);
  memberRoutes(deps, routes);
  environmentRoutes(routes);
  variableRoutes(deps, routes);
  copyRoutes(deps, routes);
  transferRoutes(deps, routes);
  auditRoutes(deps, routes);
  return routes;
}
