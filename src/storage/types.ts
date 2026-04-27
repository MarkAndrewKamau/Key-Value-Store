export type JsonPrimitive = string | number | boolean | null;

export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | {
      [key: string]: JsonValue;
    };

export interface VersionStamp {
  sequenceNumber: number;
  timestamp: string;
  sourceNodeId: string;
}

export interface StorageRecord {
  key: string;
  value: JsonValue;
  version: VersionStamp;
  tombstone: boolean;
}

export interface PutResult {
  key: string;
  value: JsonValue;
  version: VersionStamp;
  flushTriggered: boolean;
}

export interface GetResult {
  key: string;
  value: JsonValue;
  version: VersionStamp;
  source: "memtable" | "sstable";
}

export interface FlushResult {
  sstableId: number;
  recordCount: number;
}

export interface SSTableManifestEntry {
  id: number;
  filename: string;
  minKey: string;
  maxKey: string;
  recordCount: number;
  maxSequenceNumber: number;
  createdAt: string;
}

export function compareKeys(left: string, right: string): number {
  return left.localeCompare(right);
}

export function compareVersions(left: VersionStamp, right: VersionStamp): number {
  if (left.sequenceNumber !== right.sequenceNumber) {
    return left.sequenceNumber - right.sequenceNumber;
  }

  if (left.timestamp !== right.timestamp) {
    return left.timestamp.localeCompare(right.timestamp);
  }

  return left.sourceNodeId.localeCompare(right.sourceNodeId);
}

export function compareRecords(left: StorageRecord, right: StorageRecord): number {
  return compareVersions(left.version, right.version);
}

export function estimateRecordSize(record: StorageRecord): number {
  return Buffer.byteLength(JSON.stringify(record), "utf8");
}
