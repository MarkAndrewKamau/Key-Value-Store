import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LocalKeyValueNode } from "./node/local-node.ts";

const dataDirectory = await mkdtemp(join(tmpdir(), "kv-store-demo-"));
const node = await LocalKeyValueNode.create({
  nodeId: "node-a",
  rootDir: dataDirectory,
  memtableFlushThresholdBytes: 220,
});

await node.put("user:1", { name: "Ada", tier: "pro" });
await node.put("user:2", { name: "Grace", tier: "starter" });
await node.put("user:1", { name: "Ada", tier: "enterprise" });

console.log(`Demo data directory: ${dataDirectory}`);
console.log("user:1 ->", await node.get("user:1"));
console.log("user:2 ->", await node.get("user:2"));
console.log("state ->", await node.inspectState());

await node.close();
