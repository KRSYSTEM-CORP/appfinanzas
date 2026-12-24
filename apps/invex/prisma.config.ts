import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Migration credentials are isolated from every application role.
    url: process.env.MIGRATION_DATABASE_URL ?? "postgresql://invex_migrator:invex_migrator@127.0.0.1:5432/invex",
  },
});
