/** In-memory stand-in for the service-role client. Tests set `globalThis.walletFake.fail.*` to break one call. */
export function walletFakeState() {
  globalThis.walletFake ??= { rows: [], cards: [], users: new Map(), owner: null, fail: {} };
  return globalThis.walletFake;
}

const broken = (what) => ({ message: `fake ${what} failure`, code: "42501" });

class Query {
  constructor(table, op, payload) {
    this.table = table;
    this.op = op;
    this.payload = payload;
    this.filters = [];
    this.one = false;
  }
  eq(key, value) {
    this.filters.push([key, value]);
    return this;
  }
  limit() {
    return this;
  }
  maybeSingle() {
    this.one = true;
    return this;
  }
  matches(row) {
    return this.filters.every(([key, value]) => row[key] === value);
  }
  run() {
    const state = walletFakeState();
    const fail = state.fail;
    if (this.table === "cards") {
      if (fail.cards) return { data: null, error: broken("cards") };
      const found = state.cards.filter((row) => this.matches(row));
      return { data: this.one ? (found[0] ?? null) : found, error: null };
    }
    if (this.op === "upsert") {
      if (fail.upsert) return { error: broken("upsert") };
      const { device, serial } = this.payload;
      state.rows = state.rows.filter((row) => !(row.device === device && row.serial === serial));
      state.rows.push({ ...this.payload });
      return { error: null };
    }
    if (this.op === "delete") {
      if (fail.delete) return { error: broken("delete"), count: null };
      const before = state.rows.length;
      state.rows = state.rows.filter((row) => !this.matches(row));
      return { error: null, count: before - state.rows.length };
    }
    if (fail.select) return { data: null, error: broken("select") };
    return { data: state.rows.filter((row) => this.matches(row)), error: null };
  }
  then(resolve, reject) {
    return Promise.resolve().then(() => this.run()).then(resolve, reject);
  }
}

export function createAdminSupabaseClient() {
  const state = walletFakeState();
  return {
    from(table) {
      return {
        upsert: (payload) => new Query(table, "upsert", payload),
        delete: () => new Query(table, "delete"),
        select: () => new Query(table, "select"),
      };
    },
    auth: {
      admin: {
        async getUserById(id) {
          if (state.fail.getUser) return { data: { user: null }, error: { message: "fake network failure" } };
          const user = state.users.get(id);
          return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: "User not found" } };
        },
        async updateUserById(id, { app_metadata }) {
          if (state.fail.updateUser) return { data: { user: null }, error: { message: "fake metadata failure" } };
          const user = state.users.get(id);
          if (!user) return { data: { user: null }, error: { message: "User not found" } };
          user.app_metadata = app_metadata;
          return { data: { user }, error: null };
        },
      },
    },
  };
}
