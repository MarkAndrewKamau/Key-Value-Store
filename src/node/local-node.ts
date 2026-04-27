import { StorageEngine } from "../storage/storage-engine.ts";
import type { StorageEngineOptions } from "../storage/storage-engine.ts";
import type { FlushResult, GetResult, JsonValue, PutResult } from "../storage/types.ts";

export interface LocalKeyValueNodeOptions extends StorageEngineOptions {}

export class LocalKeyValueNode {
  readonly nodeId: string;
  private readonly storage: StorageEngine;

  private constructor(nodeId: string, storage: StorageEngine) {
    this.nodeId = nodeId;
    this.storage = storage;
  }

  static async create(options: LocalKeyValueNodeOptions): Promise<LocalKeyValueNode> {
    const storage = await StorageEngine.open(options);
    return new LocalKeyValueNode(options.nodeId, storage);
  }

  async put(key: string, value: JsonValue): Promise<PutResult> {
    return this.storage.put(key, value);
  }

  async get(key: string): Promise<GetResult | null> {
    return this.storage.get(key);
  }

  async flush(): Promise<FlushResult | null> {
    return this.storage.flush();
  }

  async inspectState(): Promise<{
    nodeId: string;
    memtableKeys: string[];
    memtableSizeBytes: number;
    sstables: Awaited<ReturnType<StorageEngine["inspectState"]>>["sstables"];
  }> {
    return this.storage.inspectState();
  }

  async close(): Promise<void> {
    await this.storage.close();
  }
}
