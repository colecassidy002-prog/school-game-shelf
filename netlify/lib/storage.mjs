// Storage for the game library, kept in Netlify Blobs so it survives redeploys
// and does not depend on your computer being on.
//
//   store "library": one JSON document ("games") holding every game listing
//   store "covers":  one image per game, keyed by the game's id
//   store "limits":  sign-in attempt counters for rate limiting
//
// Tests swap in an in-memory version with useStoreFactory().
import { getStore } from "@netlify/blobs";

let factory = (name) => getStore({ name, consistency: "strong" });
export function useStoreFactory(fn) { factory = fn; }
const store = (name) => factory(name);

const LIB = "games";

export async function readLibrary() {
  const data = await store("library").get(LIB, { type: "json" });
  return Array.isArray(data?.games) ? data.games : [];
}

export async function writeLibrary(games) {
  await store("library").setJSON(LIB, { games, updatedAt: new Date().toISOString() });
}

export async function putCover(id, bytes, contentType) {
  await store("covers").set(id, bytes, { metadata: { contentType, size: bytes.byteLength } });
}

export async function getCover(id) {
  return store("covers").getWithMetadata(id, { type: "arrayBuffer" });
}

export async function deleteCover(id) {
  await store("covers").delete(id);
}

export async function coverUsage() {
  const { blobs } = await store("covers").list();
  let bytes = 0;
  for (const b of blobs) {
    const meta = await store("covers").getMetadata(b.key);
    bytes += Number(meta?.metadata?.size) || 0;
  }
  return { count: blobs.length, bytes };
}

export async function readCounter(key) {
  return (await store("limits").get(key, { type: "json" })) || null;
}

export async function writeCounter(key, value) {
  await store("limits").setJSON(key, value);
}
