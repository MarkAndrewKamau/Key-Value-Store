import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { LocalKeyValueNode } from "../src/node/local-node.ts";
import { StorageEngine } from "../src/storage/storage-engine.ts";

test("returns the newest value from the local node", async (t) => {
  const rootDir = await mkdtemp(join(tmpdir(), "kv-store-test-"));

  const node = await LocalKeyValueNode.create({
    nodeId: "node-a",
    rootDir,
    memtableFlushThresholdBytes: 1024,
  });
  t.after(async () => {
    await node.close();
    await rm(rootDir, { recursive: true, force: true });
  });

  await node.put("account:1", { balance: 25 });
  await node.put("account:1", { balance: 30 });

  const result = await node.get("account:1");
  assert.deepEqual(result?.value, { balance: 30 });
  assert.equal(result?.source, "memtable");
});

test("replays the commit log after a simulated crash", async (t) => {
  const rootDir = await mkdtemp(join(tmpdir(), "kv-store-test-"));

  const engine = await StorageEngine.open({
    nodeId: "node-a",
    rootDir,
    memtableFlushThresholdBytes: 1024 * 1024,
  });

  await engine.put("session:1", { status: "open" });

  const recoveredEngine = await StorageEngine.open({
    nodeId: "node-a",
    rootDir,
    memtableFlushThresholdBytes: 1024 * 1024,
  });
  t.after(async () => {
    await recoveredEngine.close();
    await engine.close();
    await rm(rootDir, { recursive: true, force: true });
  });

  const result = await recoveredEngine.get("session:1");
  assert.deepEqual(result?.value, { status: "open" });
  assert.equal(result?.source, "memtable");
});

test("loads flushed data from SSTables on restart", async (t) => {
  const rootDir = await mkdtemp(join(tmpdir(), "kv-store-test-"));

  const node = await LocalKeyValueNode.create({
    nodeId: "node-a",
    rootDir,
    memtableFlushThresholdBytes: 1024,
  });

  await node.put("user:1", { name: "Lin" });
  const flush = await node.flush();

  assert.equal(flush?.recordCount, 1);

  const reopened = await LocalKeyValueNode.create({
    nodeId: "node-a",
    rootDir,
    memtableFlushThresholdBytes: 1024,
  });
  t.after(async () => {
    await reopened.close();
    await node.close();
    await rm(rootDir, { recursive: true, force: true });
  });

  const result = await reopened.get("user:1");
  const state = await reopened.inspectState();

  assert.deepEqual(result?.value, { name: "Lin" });
  assert.equal(result?.source, "sstable");
  assert.equal(state.sstables.length, 1);
});
