import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync, chmodSync } from "node:fs";
import path from "node:path";

const [destinationArg, image, ...flags] = process.argv.slice(2);
if (!destinationArg || !/^kr-invex:[a-f0-9]{12,40}$/.test(image ?? "") ||
    flags.some((flag) => flag !== "--dry-run")) {
  throw new Error("Uso: node apps/invex/scripts/sync-reference.mjs <carpeta existente> kr-invex:<etiqueta> [--dry-run]");
}
const dryRun = flags.includes("--dry-run");
const git = (...args) => execFileSync("git", args, { maxBuffer: 64 * 1024 * 1024 });
const repo = realpathSync(git("rev-parse", "--show-toplevel").toString().trim());
const destination = realpathSync(destinationArg);
if (destination === repo || destination.startsWith(repo + path.sep)) {
  throw new Error("La carpeta de referencia debe estar fuera del repositorio.");
}
const versionFile = checkedPath(destination, "VERSION.md");
const version = readFileSync(versionFile, "utf8");
const old = version.match(/Commit publicado: ([a-f0-9]{40})/)?.[1];
const head = git("rev-parse", "HEAD").toString().trim();
if (!old) throw new Error("No se encontró el commit anterior en VERSION.md.");
git("cat-file", "-e", old + "^{commit}");
if (head !== git("rev-parse", "origin/main").toString().trim()) {
  throw new Error("Sincroniza desde el commit publicado de origin/main.");
}
const imageCommit = image.split(":")[1];
git("merge-base", "--is-ancestor", imageCommit, head);
git("diff", "--quiet", imageCommit, head, "--", "apps/invex");
if (old === head) {
  console.log("La carpeta ya corresponde a esta versión.");
  process.exit(0);
}
const allowed = (name) =>
  (name.startsWith("apps/invex/") || name.startsWith("docs/INVEX/") ||
   /^docs\/INVEX-[A-Z0-9-]+\.md$/.test(name) || name.startsWith("infra/contabo/invex/")) &&
  !name.split("/").some((part) => part.startsWith(".env") && part !== ".env.example") &&
  !/\.(pem|key|p12|pfx)$/i.test(name);
const names = git("diff", "--no-renames", "--name-only", "-z", old, head).toString().split("\0").filter(allowed);
const gitFile = (revision, name) => {
  // A missing file is expected for additions and removals. Other Git errors
  // must stop the sync instead of being mistaken for a deletion.
  if (!git("ls-tree", "-z", revision, "--", name).length) return null;
  return git("show", revision + ":" + name);
};
function checkedPath(base, name) {
  const result = path.resolve(base, name);
  if (!result.startsWith(base + path.sep)) throw new Error("Ruta fuera de la carpeta de referencia.");
  let current = base;
  for (const segment of name.split("/")) {
    current = path.join(current, segment);
    try {
      if (lstatSync(current).isSymbolicLink()) throw new Error("Enlace simbólico no permitido: " + current);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return result;
}
const archive = checkedPath(destination, "_archivo-anterior/sincronizacion-" + head.slice(0, 12));
let backups = 0;
for (const name of names) {
  const target = checkedPath(destination, name);
  const before = gitFile(old, name);
  const after = gitFile(head, name);
  const current = existsSync(target) ? readFileSync(target) : null;
  const equal = (a, b) => a !== null && b !== null && a.equals(b);
  if (current && ((!equal(current, before) && !equal(current, after)) || !after)) {
    backups++;
    if (!dryRun) {
      const backup = checkedPath(archive, name);
      mkdirSync(path.dirname(backup), { recursive: true });
      writeFileSync(backup, current);
    }
  }
  if (dryRun) continue;
  if (after) {
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, after);
    const mode = git("ls-tree", head, "--", name).toString().slice(0, 6);
    chmodSync(target, mode === "100755" ? 0o755 : 0o644);
  } else if (current) {
    unlinkSync(target);
  }
}
if (!dryRun) {
  mkdirSync(archive, { recursive: true });
  writeFileSync(path.join(archive, "VERSION.md"), version);
  writeFileSync(versionFile, "# Versión de referencia\n\n- Repositorio: KRSYSTEM-CORP/appfinanzas\n- Rama: main\n- Commit publicado: " +
    head + "\n- Imagen de Invex: " + image + "\n- Fecha de copia: " + new Date().toISOString().slice(0, 10) + "\n");
}
console.log((dryRun ? "Simulación" : "Sincronización") + ": " + names.length + " archivos, " + backups + " copias locales preservadas.");
