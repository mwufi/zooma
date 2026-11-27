// Storage for Zooma: a tiny key/value blob store.
// Production uses one GCS bucket (ZOOMA_BUCKET). Local dev and tests use a
// directory (ZOOMA_DATA_DIR). Keys look like "runs/<id>/run.json".
import { mkdir, readFile, writeFile, readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

export function createStore(env = process.env) {
  if (env.ZOOMA_BUCKET) return gcsStore(env.ZOOMA_BUCKET);
  return fsStore(env.ZOOMA_DATA_DIR || ".data");
}

function fsStore(root) {
  const path = (key) => join(root, key);
  return {
    kind: "fs",
    async get(key) {
      try {
        return await readFile(path(key));
      } catch (e) {
        if (e.code === "ENOENT") return null;
        throw e;
      }
    },
    async put(key, body) {
      await mkdir(dirname(path(key)), { recursive: true });
      await writeFile(path(key), body);
    },
    async exists(key) {
      try {
        await stat(path(key));
        return true;
      } catch {
        return false;
      }
    },
    async list(prefix) {
      const dir = path(prefix);
      try {
        return (await readdir(dir)).map((name) => prefix + name);
      } catch {
        return [];
      }
    },
  };
}

function gcsStore(bucketName) {
  let bucketPromise;
  const bucket = () =>
    (bucketPromise ??= import("@google-cloud/storage").then(
      ({ Storage }) => new Storage().bucket(bucketName),
    ));
  return {
    kind: "gcs",
    async get(key) {
      try {
        const [buf] = await (await bucket()).file(key).download();
        return buf;
      } catch (e) {
        if (e.code === 404) return null;
        throw e;
      }
    },
    async put(key, body, contentType) {
      await (await bucket()).file(key).save(body, {
        resumable: false,
        contentType,
        metadata: { cacheControl: key.startsWith("shots/") ? "public, max-age=31536000, immutable" : "no-cache" },
      });
    },
    async exists(key) {
      const [ok] = await (await bucket()).file(key).exists();
      return ok;
    },
    // Lists immediate "children" of a prefix, like readdir.
    async list(prefix) {
      const [, , apiResponse] = await (await bucket()).getFiles({
        prefix,
        delimiter: "/",
        autoPaginate: false,
        maxResults: 1000,
      });
      const dirs = (apiResponse?.prefixes ?? []).map((p) => p.replace(/\/$/, ""));
      const files = (apiResponse?.items ?? []).map((i) => i.name);
      return [...dirs, ...files];
    },
  };
}

export async function getJson(store, key, fallback = null) {
  const buf = await store.get(key);
  return buf ? JSON.parse(buf.toString("utf8")) : fallback;
}

export async function putJson(store, key, value) {
  await store.put(key, Buffer.from(JSON.stringify(value, null, 2)), "application/json");
}
