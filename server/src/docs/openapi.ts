import { OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { registry } from "./registry";

const generator = new OpenApiGeneratorV31(registry.definitions);

export const openApiDocument = generator.generateDocument({
  openapi: "3.1.0",
  info: {
    title: "Tasklist API",
    version: "1.0.0",
    description: "Interactive OpenAPI 3.1 specification and documentation explorer for Tasklist service",
  },
  servers: [
    {
      url: "/",
      description: "Default server",
    },
  ],
});

export const openApiJson = JSON.stringify(openApiDocument);
