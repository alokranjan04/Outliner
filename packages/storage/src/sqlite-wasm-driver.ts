import type { SqlDriver, SqlValue } from "./types.js";

/**
 * The parts of a sqlite-wasm `oo1.DB` (or `OpfsSAHPoolDb`) that the driver
 * uses, typed structurally so this package needs no runtime dependency on it.
 */
export interface SqliteWasmDatabase {
  // sqlite-wasm declares these with many overloads; accept any of them.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  exec(...args: any[]): unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  selectObjects(...args: any[]): Array<Record<string, unknown>>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  transaction(...args: any[]): any;
}

export function createSqliteWasmDriver(db: SqliteWasmDatabase): SqlDriver {
  return {
    exec(sql, params) {
      db.exec(params ? { sql, bind: [...params] } : { sql });
    },
    selectObjects(sql, params) {
      return db.selectObjects(sql, params ? [...params] : undefined) as Array<
        Record<string, SqlValue>
      >;
    },
    transaction<T>(work: () => T): T {
      return db.transaction(() => work()) as T;
    },
  };
}
