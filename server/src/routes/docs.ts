import fs from "node:fs";
import path from "node:path";
import express, { Request, Response, Router } from "express";
import { getAbsoluteFSPath } from "swagger-ui-dist";
import { AppError } from "../middleware/errors";

export const docsRouter = Router();

// Scoped CSP headers for Swagger UI
docsRouter.use((_req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;",
  );
  next();
});

const swaggerHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Tasklist API Documentation</title>
  <link rel="stylesheet" href="/docs/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/docs/swagger-ui-bundle.js"></script>
  <script src="/docs/swagger-ui-standalone-preset.js"></script>
  <script>
    window.onload = function() {
      SwaggerUIBundle({
        url: "/docs/openapi.yaml",
        dom_id: "#swagger-ui",
        presets: [
          SwaggerUIBundle.presets.apis,
          SwaggerUIStandalonePreset
        ],
        layout: "StandaloneLayout"
      });
    };
  </script>
</body>
</html>`;

const sendDocsHtml = (_req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(swaggerHtml);
};

// Trailing-slash redirect from /docs to /docs/ safely via req.originalUrl
docsRouter.get("/", (req: Request, res: Response, next) => {
  const pathname = req.originalUrl.split("?")[0];
  if (pathname === "/docs") {
    const search = req.originalUrl.includes("?")
      ? req.originalUrl.slice(req.originalUrl.indexOf("?"))
      : "";
    return res.redirect(302, `/docs/${search}`);
  }
  sendDocsHtml(req, res);
});

docsRouter.get("/index.html", sendDocsHtml);

// Serve raw OpenAPI specification
docsRouter.get("/openapi.yaml", (_req: Request, res: Response, next) => {
  const prodPath = path.resolve(__dirname, "../openapi.yaml");
  const devPath = path.resolve(__dirname, "../../../docs/openapi.yaml");
  const specPath = process.env.OPENAPI_SPEC_PATH || (fs.existsSync(prodPath) ? prodPath : devPath);

  res.sendFile(specPath, { headers: { "Content-Type": "application/yaml" } }, (err) => {
    if (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        next(new AppError(404, "not_found", "Specification file not found"));
      } else {
        next(err);
      }
    }
  });
});

// Mount Swagger UI static assets after custom routes
const swaggerDistPath = getAbsoluteFSPath();
docsRouter.use(express.static(swaggerDistPath, { index: false }));
