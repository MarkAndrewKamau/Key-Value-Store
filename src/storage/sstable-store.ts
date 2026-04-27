import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { parseJsonLines, serializeJsonLines } from "./json-lines.ts";
import { compareKeys } from "./types.ts";
import type { SSTableManifestEntry, StorageRecord } from "./types.ts";

const MANIFEST_FILE = "manifest.json";

export class SSTableStore {
  private readonly rootDir: string;
  private manifest: SSTableManifestEntry[];

  constructor(rootDir: string) {
    this.rootDir = rootDir;
    this.manifest = [];
  }

  get directoryPath(): string {
    return join(this.rootDir, "sstables");
  }

  get manifestPath(): string {
    return join(this.directoryPath, MANIFEST_FILE);
  }

  async initialize(): Promise<void> {
    await mkdir(this.directoryPath, { recursive: true });
    this.manifest = await this.loadManifest();
  }

  async flush(records: StorageRecord[]): Promise<SSTableManifestEntry | null> {
    if (records.length === 0) {
      return null;
    }

    const nextId = (this.manifest.at(-1)?.id ?? 0) + 1;
    const filename = `sstable-${String(nextId).padStart(6, "0")}.jsonl`;
    const tablePath = join(this.directoryPath, filename);
    const tempPath = `${tablePath}.tmp`;
    const sortedRecords = [...records].sort((left, right) => compareKeys(left.key, right.key));
    const firstRecord = sortedRecords[0];
    const lastRecord = sortedRecords.at(-1);

    if (!firstRecord || !lastRecord) {
      return null;
    }

    const entry: SSTableManifestEntry = {
      id: nextId,
      filename,
      minKey: firstRecord.key,
      maxKey: lastRecord.key,
      recordCount: sortedRecords.length,
      maxSequenceNumber: Math.max(
        ...sortedRecords.map((record) => record.version.sequenceNumber),
      ),
      createdAt: new Date().toISOString(),
    };

    await writeFile(tempPath, serializeJsonLines(sortedRecords), "utf8");
    await rename(tempPath, tablePath);

    this.manifest.push(entry);
    await this.persistManifest();

    return entry;
  }

  async get(key: string): Promise<StorageRecord | null> {
    const candidates = [...this.manifest].sort((left, right) => right.id - left.id);

    for (const table of candidates) {
      if (compareKeys(key, table.minKey) < 0 || compareKeys(key, table.maxKey) > 0) {
        continue;
      }

      const raw = await readFile(join(this.directoryPath, table.filename), "utf8");
      const records = parseJsonLines<StorageRecord>(raw);

      for (const record of records) {
        const comparison = compareKeys(record.key, key);
        if (comparison === 0) {
          return record;
        }

        if (comparison > 0) {
          break;
        }
      }
    }

    return null;
  }

  listTables(): SSTableManifestEntry[] {
    return [...this.manifest];
  }

  getMaxSequenceNumber(): number {
    return this.manifest.reduce((maxSequenceNumber, entry) => {
      return Math.max(maxSequenceNumber, entry.maxSequenceNumber);
    }, 0);
  }

  private async loadManifest(): Promise<SSTableManifestEntry[]> {
    try {
      const raw = await readFile(this.manifestPath, "utf8");
      return JSON.parse(raw) as SSTableManifestEntry[];
    } catch {
      return this.rebuildManifest();
    }
  }

  private async rebuildManifest(): Promise<SSTableManifestEntry[]> {
    const entries = await readdir(this.directoryPath, { withFileTypes: true });
    const tables = entries
      .filter((entry): entry is (typeof entries)[number] => {
        return entry.isFile() && /^sstable-\d+\.jsonl$/.test(entry.name);
      })
      .map((entry) => entry.name);

    const manifestEntries: SSTableManifestEntry[] = [];

    for (const filename of tables.sort()) {
      const raw = await readFile(join(this.directoryPath, filename), "utf8");
      const records = parseJsonLines<StorageRecord>(raw);
      const firstRecord = records[0];
      const lastRecord = records.at(-1);

      if (!firstRecord || !lastRecord) {
        continue;
      }

      manifestEntries.push({
        id: extractSstableId(filename),
        filename,
        minKey: firstRecord.key,
        maxKey: lastRecord.key,
        recordCount: records.length,
        maxSequenceNumber: Math.max(
          ...records.map((record) => record.version.sequenceNumber),
        ),
        createdAt: new Date().toISOString(),
      });
    }

    await writeFile(this.manifestPath, JSON.stringify(manifestEntries, null, 2), "utf8");
    return manifestEntries;
  }

  private async persistManifest(): Promise<void> {
    await writeFile(this.manifestPath, JSON.stringify(this.manifest, null, 2), "utf8");
  }
}

function extractSstableId(filename: string): number {
  const match = filename.match(/^sstable-(\d+)\.jsonl$/);
  if (!match) {
    throw new Error(`Invalid SSTable filename: ${filename}`);
  }

  const [, id] = match;
  if (!id) {
    throw new Error(`Missing SSTable id in filename: ${filename}`);
  }

  return Number.parseInt(id, 10);
}
