import { Router, Request, Response } from "express";
import express from "express";
import swaggerUiDist from "swagger-ui-dist";
import { openApiJson } from "../docs/openapi";

export const docsRouter = Router();

const docsCsp =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'";

const swaggerInitializerJs = `window.onload = function() {
  window.ui = SwaggerUIBundle({
    url: "/api/openapi.json",
    dom_id: "#swagger-ui",
    deepLinking: true,
    presets: [
      SwaggerUIBundle.presets.apis,
      SwaggerUIStandalonePreset
    ],
    layout: "BaseLayout"
  });
};
`;

const docsHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Tasklist API Documentation</title>
  <link rel="stylesheet" type="text/css" href="/api/docs/assets/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui" data-url="/api/openapi.json"></div>
  <script src="/api/docs/assets/swagger-ui-bundle.js"></script>
  <script src="/api/docs/assets/swagger-ui-standalone-preset.js"></script>
  <script src="/api/docs/swagger-initializer.js"></script>
  <script>
    window.onload = function() {
      if (typeof SwaggerUIBundle !== "undefined") {
        window.ui = SwaggerUIBundle({
          url: "/api/openapi.json",
          dom_id: "#swagger-ui",
          presets: [
            SwaggerUIBundle.presets.apis,
            SwaggerUIStandalonePreset
          ],
          layout: "BaseLayout"
        });
      }
    };
  </script>
</body>
</html>`;

// 1. GET /api/openapi.json (TAS-21)
docsRouter.get("/openapi.json", (_req: Request, res: Response) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(openApiJson);
});

// 2. Swagger UI static assets (TAS-22)
const getSwaggerUiPath = (): string => {
  if (swaggerUiDist && typeof (swaggerUiDist as any).getAbsoluteFSPath === "function") {
    return (swaggerUiDist as any).getAbsoluteFSPath();
  }
  if (typeof swaggerUiDist === "function") {
    return (swaggerUiDist as unknown as () => string)();
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const dist = require("swagger-ui-dist");
  return typeof dist.getAbsoluteFSPath === "function" ? dist.getAbsoluteFSPath() : dist();
};

docsRouter.use("/docs/assets", express.static(getSwaggerUiPath()));

// 3. Swagger UI initializer script for script-src 'self' CSP compliance
docsRouter.get("/docs/swagger-initializer.js", (_req: Request, res: Response) => {
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("Content-Security-Policy", docsCsp);
  res.send(swaggerInitializerJs);
});

// 4. Interactive documentation explorer GET /api/docs and GET /api/docs/ (TAS-22)
const serveDocsHtml = (_req: Request, res: Response) => {
  res.setHeader("Content-Security-Policy", docsCsp);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(docsHtml);
};

docsRouter.get("/docs", serveDocsHtml);
docsRouter.get("/docs/", serveDocsHtml);
