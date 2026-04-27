import { compareRecords, compareVersions, estimateRecordSize } from "./types.ts";
import type { StorageRecord } from "./types.ts";

export class MemTable {
  private readonly records: Map<string, StorageRecord>;
  private estimatedSizeBytes: number;

  constructor() {
    this.records = new Map<string, StorageRecord>();
    this.estimatedSizeBytes = 0;
  }

  upsert(record: StorageRecord): void {
    const existing = this.records.get(record.key);
    if (existing) {
      this.estimatedSizeBytes -= estimateRecordSize(existing);
    }

    this.records.set(record.key, record);
    this.estimatedSizeBytes += estimateRecordSize(record);
  }

  hydrate(records: StorageRecord[]): void {
    for (const record of records) {
      const existing = this.records.get(record.key);
      if (!existing || compareRecords(record, existing) >= 0) {
        this.upsert(record);
      }
    }
  }

  get(key: string): StorageRecord | null {
    return this.records.get(key) ?? null;
  }

  snapshot(): StorageRecord[] {
    return Array.from(this.records.values()).sort((left, right) =>
      left.key.localeCompare(right.key),
    );
  }

  removeKeys(keys: Iterable<string>): void {
    for (const key of keys) {
      const existing = this.records.get(key);
      if (!existing) {
        continue;
      }

      this.estimatedSizeBytes -= estimateRecordSize(existing);
      this.records.delete(key);
    }
  }

  shouldFlush(thresholdBytes: number): boolean {
    return this.estimatedSizeBytes >= thresholdBytes;
  }

  sizeInBytes(): number {
    return this.estimatedSizeBytes;
  }

  keys(): string[] {
    return Array.from(this.records.keys()).sort((left, right) => left.localeCompare(right));
  }

  getMaxSequenceNumber(): number {
    let maxSequenceNumber = 0;

    for (const record of this.records.values()) {
      if (compareVersions(record.version, {
        sequenceNumber: maxSequenceNumber,
        timestamp: "",
        sourceNodeId: "",
      }) > 0) {
        maxSequenceNumber = record.version.sequenceNumber;
      }
    }

    return maxSequenceNumber;
  }
}
