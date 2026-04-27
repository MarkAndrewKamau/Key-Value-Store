# Key-Value Store

This repository starts with a simulator-first TypeScript implementation of a distributed key-value store. The current slice focuses on the storage engine that a single node would use before we add partitioning, replication, quorums, and failure handling.

## Current scope

- Append-only commit log for durability
- In-memory memtable for fast writes and reads
- Immutable SSTables for flushed on-disk state
- Recovery from commit log and SSTables on restart
- Thin local node wrapper so we can grow into an in-process cluster simulator

## Run it

Node 24 can run these `.ts` files directly with type stripping, so runtime verification does not depend on `tsc`.

```bash
npm test
npm run demo
```

## Roadmap

1. Add consistent hashing and virtual nodes.
2. Introduce a coordinator with replication factor `N`.
3. Add quorum reads and writes with tunable `R` and `W`.
4. Layer in sloppy quorum, hinted handoff, and read repair.
5. Replace single-version records with conflict-aware version metadata.
