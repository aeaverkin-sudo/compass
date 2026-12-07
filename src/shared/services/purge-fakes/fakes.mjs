/** In-memory stand-ins for everything `runPurge` and the Delete account route touch. */
export function purgeFakeState() {
  globalThis.purgeFake ??= {
    profiles: [],
    counts: {},
    owner: null,
    queries: [],
    lists: [],
    calls: [],
  };
  return globalThis.purgeFake;
}

function note(name, ...args) {
  purgeFakeState().calls.push([name, ...args]);
}

class Query {
  constructor(table) {
    this.table = table;
    this.op = "select";
    this.one = false;
    purgeFakeState().queries.push(table);
  }
  select() {
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  update() {
    this.op = "update";
    return this;
  }
  eq() {
    return this;
  }
  in() {
    return this;
  }
  is() {
    return this;
  }
  lt() {
    return this;
  }
  lte() {
    return this;
  }
  order() {
    return this;
  }
  limit() {
    return this;
  }
  contains() {
    return this;
  }
  maybeSingle() {
    this.one = true;
    return this;
  }
  run() {
    const state = purgeFakeState();
    if (this.op === "delete") return { error: null, count: state.counts[this.table] ?? 0 };
    if (this.table === "profiles") return { data: state.profiles, error: null };
    return { data: this.one ? null : [], error: null };
  }
  then(resolve, reject) {
    return Promise.resolve().then(() => this.run()).then(resolve, reject);
  }
}

export function createAdminSupabaseClient() {
  return {
    from: (table) => new Query(table),
    storage: {
      from: (bucket) => ({
        async list(prefix) {
          purgeFakeState().lists.push([bucket, prefix]);
          return { data: [], error: null };
        },
      }),
    },
  };
}

export const NOTES_PENDING_MS = 30 * 24 * 60 * 60 * 1000;

export async function deleteOwnAccount(userId) {
  note("deleteOwnAccount", userId);
}

export async function requireOwnerId() {
  const owner = purgeFakeState().owner;
  return owner ? { ok: true, id: owner } : { ok: false, status: 401, error: "Sign in" };
}

export async function deleteAttachment(id) {
  note("deleteAttachment", id);
}

export async function removeStoredObject(path, bucket) {
  note("removeStoredObject", path, bucket);
}

export async function transferIdsHeldByCopying() {
  note("transferIdsHeldByCopying");
  return new Set();
}

export async function purgeExpiredGuestReceipts() {
  note("purgeExpiredGuestReceipts");
  return purgeFakeState().counts.guestReceipts ?? 0;
}

export async function receiptReferencedAttachmentIds() {
  return new Set();
}

export async function purgeProductCounts() {
  note("purgeProductCounts");
  return purgeFakeState().counts.productCounts ?? 0;
}
