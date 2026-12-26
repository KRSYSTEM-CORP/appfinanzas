const URL_NAMES = [
  "DATABASE_URL",
  "AUTH_DATABASE_URL",
  "SIGNUP_DATABASE_URL",
  "PLATFORM_ADMIN_DATABASE_URL",
] as const;

/** Validate the deployment boundary without including connection strings in errors. */
export function assertInvexDatabaseIsolation(env: Record<string, string | undefined>): void {
  if (env.MIGRATION_DATABASE_URL || env.SOURCE_DATABASE_URL) {
    throw new Error("Invex no debe recibir conexiones de migración o importación en ejecución.");
  }
  const connections = URL_NAMES.map((name) => {
    try {
      const url = new URL(env[name] ?? "");
      const sslMode = url.searchParams.get("sslmode");
      // The current PostgreSQL container uses the private Docker network without
      // TLS. Other hosts must explicitly request SSL.
      const privateDockerConnection = url.hostname === "postgres" && (url.port || "5432") === "5432" && sslMode === "disable";
      if (
        !["postgres:", "postgresql:"].includes(url.protocol) ||
        !url.hostname || !url.username || url.pathname !== "/kr_invex" ||
        url.searchParams.getAll("sslmode").length !== 1 ||
        !(privateDockerConnection || ["require", "verify-ca", "verify-full"].includes(sslMode ?? "")) ||
        [...url.searchParams.keys()].some((key) => key !== "sslmode") ||
        url.hash
      ) throw new Error();
      return { host: url.hostname.toLowerCase(), port: url.port || "5432", user: decodeURIComponent(url.username) };
    } catch {
      throw new Error(`La conexión ${name} debe usar la base dedicada de Invex y su configuración SSL.`);
    }
  });
  if (new Set(connections.map(({ host, port }) => `${host}:${port}`)).size !== 1) {
    throw new Error("Las conexiones de Invex deben apuntar al mismo servidor de base de datos.");
  }
  if (new Set(connections.map(({ user }) => user)).size !== connections.length) {
    throw new Error("Cada conexión de Invex debe usar un usuario de base de datos distinto.");
  }
}
