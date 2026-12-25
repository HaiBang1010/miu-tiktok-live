import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openStore } from '../src/store/index.js';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../drizzle');

/** Migrates a fresh database file only up to migration `last` (by its tag), as an older core left it. */
function migrateUpTo(path: string, workDir: string, last: string): void {
  const dir = join(workDir, 'migrations');
  cpSync(MIGRATIONS_DIR, dir, { recursive: true });
  const journalPath = join(dir, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] };
  const end = journal.entries.findIndex((e) => e.tag === last);
  writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, end + 1) }));
  const sqlite = new Database(path);
  migrate(drizzle(sqlite), { migrationsFolder: dir });
  sqlite.close();
}

describe('the week 4 gifts migration', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'miu-migrate-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps cats, sessions and players stored before it, and starts storing gifts', () => {
    const path = join(dir, 'miu.db');
    migrateUpTo(path, dir, '0002_round_team_scores');
    const old = new Database(path);
    old
      .prepare(
        "INSERT INTO cats (id, name, level, xp, outfit_id, outfit_by_user) VALUES (1, 'Miu Cam', 3, 2400, 'default', 'someone')",
      )
      .run();
    old.prepare('INSERT INTO sessions (id, started_at, ended_at) VALUES (1, 100, 200)').run();
    old
      .prepare(
        "INSERT INTO players (user_id, nickname, xp_total, xp_week, first_seen, last_seen) VALUES ('u1', 'Lan', 40, 40, 100, 200)",
      )
      .run();
    old.close();

    const store = openStore(path);
    expect(store.cats()).toEqual([{ id: 1, name: 'Miu Cam', exp: 2400, level: 3 }]);
    expect(store.sessionHistory(1)).toMatchObject({ id: 1, startedAt: 100, endedAt: 200 });
    expect(store.player('u1')).toMatchObject({ nickname: 'Lan', expTotal: 40 });

    store.recordGift({
      sessionId: 1,
      userId: 'u1',
      giftName: 'Rose',
      giftId: 5655,
      repeatCount: 3,
      diamonds: 1,
      catId: 1,
      itemId: 'food-kibble',
      createdAt: 150,
    });
    store.recordGift({
      sessionId: null,
      userId: 'u2',
      giftName: 'Mystery',
      giftId: 0,
      repeatCount: 1,
      diamonds: 7,
      catId: null,
      itemId: null,
      createdAt: 300,
    });
    expect(store.gifts()).toEqual([
      {
        id: 1,
        sessionId: 1,
        userId: 'u1',
        giftName: 'Rose',
        giftId: 5655,
        repeatCount: 3,
        diamonds: 1,
        catId: 1,
        itemId: 'food-kibble',
        createdAt: 150,
      },
      {
        id: 2,
        sessionId: null,
        userId: 'u2',
        giftName: 'Mystery',
        giftId: 0,
        repeatCount: 1,
        diamonds: 7,
        catId: null,
        itemId: null,
        createdAt: 300,
      },
    ]);
    store.close();

    // Outfits follow levels now; nothing records who gave an outfit.
    const migrated = new Database(path);
    const columns = migrated.prepare('PRAGMA table_info(cats)').all() as { name: string }[];
    migrated.close();
    expect(columns.map((c) => c.name)).not.toContain('outfit_by_user');
  });
});

describe('the cat outfit column migration', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'miu-migrate-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps every cat and its EXP, and drops outfit_id: the outfit always comes from the level', () => {
    const path = join(dir, 'miu.db');
    migrateUpTo(path, dir, '0003_gifts');
    const old = new Database(path);
    const insert = old.prepare('INSERT INTO cats (id, name, level, xp, outfit_id) VALUES (?, ?, ?, ?, ?)');
    insert.run(1, 'Miu Cam', 4, 3200, null);
    insert.run(2, 'Miu Xám', 2, 1500, 'outfit-a');
    old.close();

    const store = openStore(path);
    expect(store.cats()).toEqual([
      { id: 1, name: 'Miu Cam', exp: 3200, level: 4 },
      { id: 2, name: 'Miu Xám', exp: 1500, level: 2 },
    ]);
    store.close();

    const migrated = new Database(path);
    const columns = migrated.prepare('PRAGMA table_info(cats)').all() as { name: string }[];
    migrated.close();
    expect(columns.map((c) => c.name)).not.toContain('outfit_id');
  });
});

describe('the cat needs columns migration', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'miu-migrate-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps every cat with its name, level and EXP, and drops the unused needs columns', () => {
    const path = join(dir, 'miu.db');
    migrateUpTo(path, dir, '0004_drop_cat_outfit_id');
    const old = new Database(path);
    const insert = old.prepare('INSERT INTO cats (id, name, level, xp) VALUES (?, ?, ?, ?)');
    insert.run(1, 'Miu Cam', 5, 4100);
    insert.run(3, 'Miu Trắng', 1, 0);
    old.close();

    const store = openStore(path);
    expect(store.cats()).toEqual([
      { id: 1, name: 'Miu Cam', exp: 4100, level: 5 },
      { id: 3, name: 'Miu Trắng', exp: 0, level: 1 },
    ]);
    store.close();

    const migrated = new Database(path);
    const columns = migrated.prepare('PRAGMA table_info(cats)').all() as { name: string }[];
    migrated.close();
    expect(columns.map((c) => c.name).sort()).toEqual(['id', 'level', 'name', 'xp']);
  });
});
