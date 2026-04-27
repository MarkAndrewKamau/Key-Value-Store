import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { parseJsonLines } from "./json-lines.ts";
import type { StorageRecord } from "./types.ts";

const ACTIVE_COMMIT_LOG_FILE = "active.log";

export class CommitLog {
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = rootDir;
  }

  get directoryPath(): string {
    return join(this.rootDir, "commit-log");
  }

  get activeFilePath(): string {
    return join(this.directoryPath, ACTIVE_COMMIT_LOG_FILE);
  }

  async initialize(): Promise<void> {
    await mkdir(this.directoryPath, { recursive: true });
    await writeFile(this.activeFilePath, "", { flag: "a" });
  }

  async append(record: StorageRecord): Promise<void> {
    await appendFile(this.activeFilePath, `${JSON.stringify(record)}\n`, "utf8");
  }

  async replay(): Promise<StorageRecord[]> {
    const raw = await readFile(this.activeFilePath, "utf8");
    return parseJsonLines<StorageRecord>(raw);
  }

  async truncate(): Promise<void> {
    await writeFile(this.activeFilePath, "", "utf8");
  }
}
