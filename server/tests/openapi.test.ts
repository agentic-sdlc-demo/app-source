import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import SwaggerParser from "@apidevtools/swagger-parser";
import { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { openApiDocument } from "../src/docs/openapi";

let app: Express;

beforeAll(async () => {
  process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "tasklist-")), "test.db");
  const mod = await import("../src/app");
  app = mod.createApp();
});

describe("TAS-18: Core schemas & error envelopes", () => {
  it("registers all required schemas in components.schemas", () => {
    const schemas = openApiDocument.components?.schemas;
    expect(schemas).toBeDefined();
    const requiredSchemas = [
      "List",
      "Task",
      "ValidationError",
      "NotFoundError",
      "ConflictAlreadyDoneError",
      "ConflictAlreadyOpenError",
      "RateLimitedError",
      "InternalError",
    ];
    for (const name of requiredSchemas) {
      expect(schemas).toHaveProperty(name);
    }
  });

  it("ensures each error schema matches the standard error envelope structure", () => {
    const schemas = openApiDocument.components?.schemas as Record<string, any>;
    const errorSchemas = [
      "ValidationError",
      "NotFoundError",
      "ConflictAlreadyDoneError",
      "ConflictAlreadyOpenError",
      "RateLimitedError",
      "InternalError",
    ];
    for (const name of errorSchemas) {
      const s = schemas[name];
      expect(s.type).toBe("object");
      expect(s.properties).toHaveProperty("error");
      const errProp = s.properties.error;
      expect(errProp.type).toBe("object");
      expect(errProp.properties).toHaveProperty("code");
      expect(errProp.properties).toHaveProperty("message");
    }
  });

  it("validates constraints and types on List schema", () => {
    const listSchema = (openApiDocument.components?.schemas as Record<string, any>)["List"];
    expect(listSchema.type).toBe("object");
    expect(listSchema.properties.id.type).toBe("string");
    expect(listSchema.properties.id.format).toBe("uuid");
    expect(listSchema.properties.name.type).toBe("string");
    expect(listSchema.properties.name.minLength).toBe(1);
    expect(listSchema.properties.name.maxLength).toBe(100);
    expect(listSchema.properties.createdAt.format).toBe("date-time");
    expect(listSchema.properties.updatedAt.format).toBe("date-time");
  });

  it("validates constraints and types on Task schema", () => {
    const taskSchema = (openApiDocument.components?.schemas as Record<string, any>)["Task"];
    expect(taskSchema.type).toBe("object");
    expect(taskSchema.properties.id.type).toBe("string");
    expect(taskSchema.properties.id.format).toBe("uuid");
    expect(taskSchema.properties.listId.type).toBe("string");
    expect(taskSchema.properties.listId.format).toBe("uuid");
    expect(taskSchema.properties.title.type).toBe("string");
    expect(taskSchema.properties.title.minLength).toBe(1);
    expect(taskSchema.properties.title.maxLength).toBe(200);
    expect(taskSchema.properties.dueDate.pattern).toBe("^\\d{4}-\\d{2}-\\d{2}$");
    expect(taskSchema.properties.createdAt.format).toBe("date-time");
    expect(taskSchema.properties.updatedAt.format).toBe("date-time");
  });
});

describe("TAS-19: Health and list endpoint contracts", () => {
  it("spec.paths['/healthz'].get defines a 200 response with status 'ok'", () => {
    const getHealth = openApiDocument.paths?.["/healthz"]?.get;
    expect(getHealth).toBeDefined();
    const resp200 = getHealth?.responses?.["200"];
    expect(resp200).toBeDefined();
    const schema = (resp200 as any)?.content?.["application/json"]?.schema;
    expect(schema).toBeDefined();
    expect(schema.properties.status).toBeDefined();
  });

  it("spec.paths['/api/lists'].get defines limit and offset queries and items/total response", () => {
    const getLists = openApiDocument.paths?.["/api/lists"]?.get;
    expect(getLists).toBeDefined();
    const params = getLists?.parameters as Array<{ in: string; name: string }>;
    expect(params.find((p) => p.name === "limit" && p.in === "query")).toBeDefined();
    expect(params.find((p) => p.name === "offset" && p.in === "query")).toBeDefined();

    const resp200 = (getLists?.responses?.["200"] as any)?.content?.["application/json"]?.schema;
    expect(resp200.properties).toHaveProperty("items");
    expect(resp200.properties).toHaveProperty("total");
  });

  it("spec.paths['/api/lists'].post defines request body with name and 201 response with Location", () => {
    const postList = openApiDocument.paths?.["/api/lists"]?.post;
    expect(postList).toBeDefined();
    const bodySchema = (postList?.requestBody as any)?.content?.["application/json"]?.schema;
    expect(bodySchema).toBeDefined();
    const schemas = openApiDocument.components?.schemas as Record<string, any>;
    const resolved = bodySchema.$ref ? schemas[bodySchema.$ref.split("/").pop()!] : bodySchema;
    expect(resolved.properties).toHaveProperty("name");

    const resp201 = postList?.responses?.["201"] as any;
    expect(resp201).toBeDefined();
    expect(resp201.headers).toHaveProperty("Location");
  });
});

describe("TAS-20: Task endpoint contracts", () => {
  it("spec.paths['/api/lists/{listId}/tasks'].get documents path param listId, queries, and 200 response", () => {
    const getTasks = openApiDocument.paths?.["/api/lists/{listId}/tasks"]?.get;
    expect(getTasks).toBeDefined();
    const params = getTasks?.parameters as Array<{ in: string; name: string }>;
    expect(params.find((p) => p.name === "listId" && p.in === "path")).toBeDefined();
    expect(params.find((p) => p.name === "status" && p.in === "query")).toBeDefined();
    expect(params.find((p) => p.name === "priority" && p.in === "query")).toBeDefined();
    expect(params.find((p) => p.name === "dueBefore" && p.in === "query")).toBeDefined();
    expect(params.find((p) => p.name === "limit" && p.in === "query")).toBeDefined();
    expect(params.find((p) => p.name === "offset" && p.in === "query")).toBeDefined();

    const resp200 = (getTasks?.responses?.["200"] as any)?.content?.["application/json"]?.schema;
    expect(resp200.properties).toHaveProperty("items");
    expect(resp200.properties).toHaveProperty("total");
  });

  it("spec.paths['/api/lists/{listId}/tasks'].post documents path param listId, body schema, and 201 response with Location", () => {
    const postTask = openApiDocument.paths?.["/api/lists/{listId}/tasks"]?.post;
    expect(postTask).toBeDefined();
    const params = postTask?.parameters as Array<{ in: string; name: string }>;
    expect(params.find((p) => p.name === "listId" && p.in === "path")).toBeDefined();

    const reqBody = (postTask?.requestBody as any)?.content?.["application/json"]?.schema;
    expect(reqBody).toBeDefined();

    const resp201 = postTask?.responses?.["201"] as any;
    expect(resp201).toBeDefined();
    expect(resp201.headers).toHaveProperty("Location");
  });

  it("spec.paths['/api/tasks/{id}'].patch documents optional fields and 200 response", () => {
    const patchTask = openApiDocument.paths?.["/api/tasks/{id}"]?.patch;
    expect(patchTask).toBeDefined();
    const params = patchTask?.parameters as Array<{ in: string; name: string }>;
    expect(params.find((p) => p.name === "id" && p.in === "path")).toBeDefined();

    const reqBody = (patchTask?.requestBody as any)?.content?.["application/json"]?.schema;
    expect(reqBody).toBeDefined();

    const resp200 = patchTask?.responses?.["200"] as any;
    expect(resp200).toBeDefined();
  });

  it("spec.paths['/api/tasks/{id}'].delete documents 204 response", () => {
    const deleteTask = openApiDocument.paths?.["/api/tasks/{id}"]?.delete;
    expect(deleteTask).toBeDefined();
    const params = deleteTask?.parameters as Array<{ in: string; name: string }>;
    expect(params.find((p) => p.name === "id" && p.in === "path")).toBeDefined();
    expect(deleteTask?.responses?.["204"]).toBeDefined();
  });

  it("spec.paths['/api/tasks/{id}/complete'].post and reopen document 200 response and 409 conflict schema", () => {
    const complete = openApiDocument.paths?.["/api/tasks/{id}/complete"]?.post;
    expect(complete).toBeDefined();
    expect(complete?.responses?.["200"]).toBeDefined();
    expect(complete?.responses?.["409"]).toBeDefined();

    const reopen = openApiDocument.paths?.["/api/tasks/{id}/reopen"]?.post;
    expect(reopen).toBeDefined();
    expect(reopen?.responses?.["200"]).toBeDefined();
    expect(reopen?.responses?.["409"]).toBeDefined();
  });
});

describe("TAS-21: OpenAPI JSON endpoint and cache", () => {
  it("GET /api/openapi.json returns 200 with application/json, cache headers, and security headers", async () => {
    const res = await request(app).get("/api/openapi.json");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.headers["cache-control"]).toBe("public, max-age=3600");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");

    expect(res.body.openapi).toBe("3.1.0");
    expect(res.body.info.title).toBe("Tasklist API");
    expect(res.body.info.version).toBe("1.0.0");
  });
});

describe("TAS-22: Swagger UI and route-scoped CSP", () => {
  it("GET /api/docs and GET /api/docs/ return 200 with text/html and route-scoped CSP", async () => {
    for (const url of ["/api/docs", "/api/docs/"]) {
      const res = await request(app).get(url);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/html");
      expect(res.headers["content-security-policy"]).toContain("style-src 'self' 'unsafe-inline'");
      expect(res.text).toContain("/api/openapi.json");
      expect(res.text).toContain("/api/docs/assets/swagger-ui.css");
      expect(res.text).toContain("/api/docs/assets/swagger-ui-bundle.js");
    }
  });

  it("serves static assets from Swagger UI under /api/docs/assets/", async () => {
    const res = await request(app).get("/api/docs/assets/swagger-ui.css");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/css/);
  });

  it("retains restrictive default CSP on other routes like GET /api/lists", async () => {
    const res = await request(app).get("/api/lists");
    expect(res.status).toBe(200);
    expect(res.headers["content-security-policy"]).toBe("default-src 'self'");
  });
});

describe("TAS-23: Automated schema validity and route coverage", () => {
  it("validates OpenAPI 3.1 document structure using @apidevtools/swagger-parser", async () => {
    const parsed = await SwaggerParser.validate(JSON.parse(JSON.stringify(openApiDocument)) as any);
    expect(parsed).toBeDefined();
    expect(parsed.openapi).toBe("3.1.0");
  });

  it("asserts complete endpoint and method coverage for all public operations", () => {
    const expectedRoutes: Array<{ method: "get" | "post" | "patch" | "delete"; path: string }> = [
      { method: "get", path: "/healthz" },
      { method: "get", path: "/api/lists" },
      { method: "post", path: "/api/lists" },
      { method: "get", path: "/api/lists/{listId}/tasks" },
      { method: "post", path: "/api/lists/{listId}/tasks" },
      { method: "patch", path: "/api/tasks/{id}" },
      { method: "delete", path: "/api/tasks/{id}" },
      { method: "post", path: "/api/tasks/{id}/complete" },
      { method: "post", path: "/api/tasks/{id}/reopen" },
    ];

    for (const { method, path } of expectedRoutes) {
      const pathItem = openApiDocument.paths?.[path];
      expect(pathItem, `Expected path ${path} to be defined in OpenAPI spec`).toBeDefined();
      expect((pathItem as any)?.[method], `Expected ${method.toUpperCase()} ${path} to be defined`).toBeDefined();
    }
  });

  it("asserts exclusion of internal /metrics endpoint from OpenAPI specification", () => {
    expect(openApiDocument.paths?.["/metrics"]).toBeUndefined();
    expect(openApiDocument.paths?.["/api/metrics"]).toBeUndefined();
  });
});
