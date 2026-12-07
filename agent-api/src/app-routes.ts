import { Router, type Express, type RequestHandler } from "express";

import { requireCurrentOrganization, requireCurrentUser, requireInternalRole } from "./auth/current-user.js";

type AdminRouterLike = Router & {
  systemSettingsRouter?: Router;
};

export function registerCommonApiRoutes(
  app: Pick<Express, "use">,
  options: {
    currentUserMiddleware: RequestHandler;
    authRouter: Router;
    rbacAdminRouter?: Router;
    adminRouter: AdminRouterLike;
    publicBrandAdminRouter?: Router;
    systemSettingsRouter?: Router;
    integrationCenterRouter?: Router;
    monitoringAdminRouter?: Router;
    resourcesAdminRouter?: Router;
    modeAdminRouter?: Router;
    codexMemoryAdminRouter?: Router;
    adminSkillRouter?: Router;
    skillCatalogAdminRouter?: Router;
    portalRouter: Router;
    resourcesPortalRouter?: Router;
    portalSkillRouter?: Router;
    localBridgeRouter?: Router;
    externalWebAccessMiddleware?: RequestHandler;
    serviceTokenMiddleware: RequestHandler;
    zendeskRouter: Router;
    crestRouter?: Router;
    dwsRouter?: Router;
    actionConnectorProvisionRouter?: Router;
    actionConnectorRuntimeRouter?: Router;
    clientErrorReportRouter?: Router;
    liveCardsEventRouter?: Router;
    sendFailureRouter?: Router;
    portalPresenceRouter?: Router;
  }
): void {
  const systemSettingsMount = Router();
  systemSettingsMount.use("/system-settings", options.systemSettingsRouter ?? options.adminRouter.systemSettingsRouter ?? Router());

  app.use(options.currentUserMiddleware);
  // Portal device routes need the parsed session, while desktop pairing and polling
  // authenticate with a one-time code or device token instead of a browser cookie.
  app.use("/api/local-bridge", options.localBridgeRouter ?? Router());
  app.use(
    "/api/auth",
    options.externalWebAccessMiddleware ?? ((_req, _res, next) => next()),
    options.authRouter
  );
  app.use(
    "/api/admin",
    requireCurrentUser,
    requireCurrentOrganization,
    options.rbacAdminRouter ?? Router(),
    requireInternalRole("admin"),
    options.adminRouter,
    options.publicBrandAdminRouter ?? Router(),
    systemSettingsMount,
    options.integrationCenterRouter ?? Router(),
    options.monitoringAdminRouter ?? Router(),
    options.resourcesAdminRouter ?? Router(),
    options.modeAdminRouter ?? Router(),
    options.codexMemoryAdminRouter ?? Router(),
    options.adminSkillRouter ?? Router(),
    options.skillCatalogAdminRouter ?? Router()
  );
  app.use(
    "/api/portal",
    requireCurrentUser,
    requireCurrentOrganization,
    options.externalWebAccessMiddleware ?? ((_req, _res, next) => next()),
    options.portalRouter,
    options.resourcesPortalRouter ?? Router(),
    options.portalSkillRouter ?? Router()
  );
  app.use("/api/integrations/zendesk", options.serviceTokenMiddleware, options.zendeskRouter);
  app.use("/api/integrations/crest", options.crestRouter ?? Router());
  app.use("/api/integrations/dingtalk/dws", options.dwsRouter ?? Router());
  app.use(
    "/api/integrations/action-connectors",
    options.serviceTokenMiddleware,
    options.actionConnectorProvisionRouter ?? Router()
  );
  app.use("/api/action-connectors", options.actionConnectorRuntimeRouter ?? Router());
  // Outside /api/portal so Caddy routes it to the admin process instead of the chat slots.
  app.use("/api/client-errors", requireCurrentUser, options.clientErrorReportRouter ?? Router());
  app.use("/api/live-cards/events", requireCurrentUser, options.liveCardsEventRouter ?? Router());
  app.use("/api/send-failures", requireCurrentUser, options.sendFailureRouter ?? Router());
  app.use("/api/portal-presence", requireCurrentUser, options.portalPresenceRouter ?? Router());
  app.use(
    "/api",
    requireCurrentUser,
    requireCurrentOrganization,
    options.externalWebAccessMiddleware ?? ((_req, _res, next) => next())
  );
}
