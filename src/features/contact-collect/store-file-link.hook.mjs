import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = fileURLToPath(new URL("../../", import.meta.url));

const virtual = {
  "server-only": "export {};\n",
  "@/shared/lib/supabase/admin": `
    export function createAdminSupabaseClient() {
      return globalThis.__fileAdmin;
    }
  `,
  "@/shared/services/attachment-api": `
    export function safeOriginalName(name) {
      return typeof name === "string" ? name : null;
    }
    export async function loadAttachment(id) {
      return globalThis.__fileLoad(id);
    }
    export async function removeStoredObject(path, bucket) {
      globalThis.__fileRemoved.push({ path, bucket });
    }
    export async function deleteAttachment(id, ownerId) {
      globalThis.__fileDeleted.push({ id, ownerId });
    }
  `,
};

function withTs(file) {
  if (existsSync(file)) return file;
  if (existsSync(`${file}.ts`)) return `${file}.ts`;
  if (existsSync(`${file}.tsx`)) return `${file}.tsx`;
  return file;
}

export async function resolve(specifier, context, next) {
  if (virtual[specifier]) return { url: `virtual:${specifier}`, shortCircuit: true };
  if (specifier.startsWith("@/")) {
    return { url: pathToFileURL(withTs(join(src, specifier.slice(2)))).href, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    const parent = fileURLToPath(context.parentURL);
    if (parent.includes("/compass/src/")) {
      return { url: pathToFileURL(withTs(join(dirname(parent), specifier))).href, shortCircuit: true };
    }
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.startsWith("virtual:")) {
    return { format: "module", source: virtual[url.slice("virtual:".length)], shortCircuit: true };
  }
  return next(url, context);
}
