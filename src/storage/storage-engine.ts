import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { CommitLog } from "./commit-log.ts";
import { MemTable } from "./memtable.ts";
import { SSTableStore } from "./sstable-store.ts";
import { compareRecords } from "./types.ts";
import type {
  FlushResult,
  GetResult,
  JsonValue,
  PutResult,
  StorageRecord,
} from "./types.ts";

export interface StorageEngineOptions {
  rootDir: string;
  nodeId: string;
  memtableFlushThresholdBytes?: number;
}

interface ResolvedStorageEngineOptions {
  rootDir: string;
  nodeId: string;
  memtableFlushThresholdBytes: number;
}

export class StorageEngine {
  private readonly options: ResolvedStorageEngineOptions;
  private readonly commitLog: CommitLog;
  private readonly memtable: MemTable;
  private readonly sstableStore: SSTableStore;
  private writeQueue: Promise<void>;
  private sequenceNumber: number;
  private closed: boolean;

  private constructor(options: ResolvedStorageEngineOptions) {
    this.options = options;
    this.commitLog = new CommitLog(options.rootDir);
    this.memtable = new MemTable();
    this.sstableStore = new SSTableStore(options.rootDir);
    this.writeQueue = Promise.resolve();
    this.sequenceNumber = 0;
    this.closed = false;
  }

  static async open(options: StorageEngineOptions): Promise<StorageEngine> {
    const engine = new StorageEngine({
      rootDir: options.rootDir,
      nodeId: options.nodeId,
      memtableFlushThresholdBytes: options.memtableFlushThresholdBytes ?? 64 * 1024,
    });

    await engine.initialize();
    return engine;
  }

  async put(key: string, value: JsonValue): Promise<PutResult> {
    this.assertOpen();

    return this.enqueueWrite(async () => {
      const record = this.createRecord(key, value);
      await this.commitLog.append(record);
      this.memtable.upsert(record);

      let flushTriggered = false;
      if (this.memtable.shouldFlush(this.options.memtableFlushThresholdBytes)) {
        await this.flushMemtable();
        flushTriggered = true;
      }

      return {
        key,
        value,
        version: record.version,
        flushTriggered,
      };
    });
  }

  async get(key: string): Promise<GetResult | null> {
    this.assertOpen();
    await this.writeQueue;

    const memtableRecord = this.memtable.get(key);
    const sstableRecord = await this.sstableStore.get(key);
    const winner = pickNewestRecord(memtableRecord, sstableRecord);

    if (!winner || winner.record.tombstone) {
      return null;
    }

    return {
      key: winner.record.key,
      value: winner.record.value,
      version: winner.record.version,
      source: winner.source,
    };
  }

  async flush(): Promise<FlushResult | null> {
    this.assertOpen();
    return this.enqueueWrite(async () => this.flushMemtable());
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }

    await this.flush();
    this.closed = true;
  }

  async inspectState(): Promise<{
    nodeId: string;
    memtableKeys: string[];
    memtableSizeBytes: number;
    sstables: ReturnType<SSTableStore["listTables"]>;
  }> {
    await this.writeQueue;
    return {
      nodeId: this.options.nodeId,
      memtableKeys: this.memtable.keys(),
      memtableSizeBytes: this.memtable.sizeInBytes(),
      sstables: this.sstableStore.listTables(),
    };
  }

  private async initialize(): Promise<void> {
    await mkdir(this.options.rootDir, { recursive: true });
    await mkdir(join(this.options.rootDir, "data"), { recursive: true });
    await this.commitLog.initialize();
    await this.sstableStore.initialize();

    const recoveredRecords = await this.commitLog.replay();
    this.memtable.hydrate(recoveredRecords);
    this.sequenceNumber = Math.max(
      this.memtable.getMaxSequenceNumber(),
      this.sstableStore.getMaxSequenceNumber(),
    );
  }

  private createRecord(key: string, value: JsonValue): StorageRecord {
    this.sequenceNumber += 1;

    return {
      key,
      value,
      version: {
        sequenceNumber: this.sequenceNumber,
        timestamp: new Date().toISOString(),
        sourceNodeId: this.options.nodeId,
      },
      tombstone: false,
    };
  }

  private async flushMemtable(): Promise<FlushResult | null> {
    const snapshot = this.memtable.snapshot();
    if (snapshot.length === 0) {
      return null;
    }

    const table = await this.sstableStore.flush(snapshot);
    if (!table) {
      return null;
    }

    this.memtable.removeKeys(snapshot.map((record) => record.key));
    await this.commitLog.truncate();

    return {
      sstableId: table.id,
      recordCount: table.recordCount,
    };
  }

  private async enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(operation);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error("Storage engine is closed.");
    }
  }
}

function pickNewestRecord(
  left: StorageRecord | null,
  right: StorageRecord | null,
): { record: StorageRecord; source: "memtable" | "sstable" } | null {
  if (left && right) {
    if (compareRecords(left, right) >= 0) {
      return { record: left, source: "memtable" };
    }

    return { record: right, source: "sstable" };
  }

  if (left) {
    return { record: left, source: "memtable" };
  }

  if (right) {
    return { record: right, source: "sstable" };
  }

  return null;
}
