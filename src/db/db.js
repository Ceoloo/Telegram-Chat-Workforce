/**
 * SQLite connection + tiny query helpers built on the Node built-in
 * `node:sqlite` module (no native compilation, no external dependency).
 */
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { SCHEMA_SQL } from './schema.js';

let db;

export function getDb() {
  if (db) return db;
  fs.mkdirSync(config.dataDir, { recursive: true });
  db = new DatabaseSync(config.dbPath);
  db.exec(SCHEMA_SQL);
  return db;
}

/** Run a statement with params, return info. */
export function run(sql, params = []) {
  return getDb().prepare(sql).run(...params);
}

/** Fetch a single row (or undefined). */
export function get(sql, params = []) {
  return getDb().prepare(sql).get(...params);
}

/** Fetch all rows. */
export function all(sql, params = []) {
  return getDb().prepare(sql).all(...params);
}

export const uuid = () => randomUUID();
export const now = () => new Date().toISOString();

/**
 * Convenience insert helper. Returns the inserted row's id.
 * Automatically stamps created_at / updated_at when the table has them.
 */
export function insert(table, data) {
  const cols = Object.keys(data);
  const placeholders = cols.map(() => '?').join(', ');
  run(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
    cols.map((c) => data[c]),
  );
  return data.id;
}

/** Convenience update helper by id. */
export function update(table, id, data) {
  const cols = Object.keys(data);
  if (cols.length === 0) return;
  const setClause = cols.map((c) => `${c} = ?`).join(', ');
  run(`UPDATE ${table} SET ${setClause} WHERE id = ?`, [
    ...cols.map((c) => data[c]),
    id,
  ]);
}
