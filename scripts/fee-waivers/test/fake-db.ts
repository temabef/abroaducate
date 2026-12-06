// Minimal in-memory stand-in for the supabase-js query builder (only what apply.ts uses).
import { randomUUID } from 'node:crypto';

type Row = Record<string, any>;

class Query {
	private filters: ((r: Row) => boolean)[] = [];
	private op: 'select' | 'update' | 'insert' = 'select';
	private values: any = null;
	private wantSingle: 'one' | 'maybe' | null = null;
	private db: FakeDb;
	private table: string;

	constructor(db: FakeDb, table: string) {
		this.db = db;
		this.table = table;
	}
	select(_cols?: string) {
		return this;
	}
	update(v: Row) {
		this.op = 'update';
		this.values = v;
		return this;
	}
	insert(v: Row | Row[]) {
		this.op = 'insert';
		this.values = v;
		return this;
	}
	eq(col: string, val: any) {
		this.filters.push((r) => r[col] === val);
		return this;
	}
	in(col: string, vals: any[]) {
		this.filters.push((r) => vals.includes(r[col]));
		return this;
	}
	single() {
		this.wantSingle = 'one';
		return this;
	}
	maybeSingle() {
		this.wantSingle = 'maybe';
		return this;
	}
	private run() {
		const rows = (this.db.tables[this.table] ??= []);
		let result: Row[] = [];
		if (this.op === 'insert') {
			const list = Array.isArray(this.values) ? this.values : [this.values];
			for (const v of list) {
				const row = { id: randomUUID(), ...v };
				rows.push(row);
				result.push(row);
			}
		} else {
			result = rows.filter((r) => this.filters.every((f) => f(r)));
			if (this.op === 'update') result.forEach((r) => Object.assign(r, this.values));
		}
		const copy = result.map((r) => ({ ...r }));
		if (this.wantSingle) {
			if (this.wantSingle === 'one' && copy.length !== 1) return { data: null, error: { message: 'not one row' } };
			return { data: copy[0] ?? null, error: null };
		}
		return { data: copy, error: null };
	}
	then(res: (v: any) => any, rej?: (e: any) => any) {
		try {
			return Promise.resolve(this.run()).then(res, rej);
		} catch (e) {
			return Promise.reject(e).then(res, rej);
		}
	}
}

export class FakeDb {
	tables: Record<string, Row[]> = {};
	from(table: string) {
		return new Query(this, table);
	}
}
