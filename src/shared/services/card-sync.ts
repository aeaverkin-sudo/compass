import { nanoid } from "nanoid";
import { codedHandle, handlesForCards, isHandleConflict, slugFromName } from "@/shared/services/card-handle";
import { photoLookValue } from "@/shared/lib/photo-look";
import { normalizeItemZones, normalizeRubricLabels, normalizeRubricOrder } from "@/shared/services/card-zones";
import type { Card, CardStatus } from "@/shared/types";
import { asCardStatus } from "@/shared/lib/card-status";
import { createBrowserSupabaseClient } from "@/shared/lib/supabase/browser";
import { editHeld, heldCardWrite, noteHeldHydrate, sendUnsentEdit, settleEditHold } from "@/shared/services/edit-hold";
import { readPortfolio } from "@/shared/lib/fill-place";
import { forgottenCardIds, pruneDeletedCards } from "@/shared/services/deleted-cards";

const UPSERT_DEBOUNCE_MS = 400;
const PUBLIC_TOKEN_LENGTH = 21;
const LIBRARY_OWNER_KEY = "aded-library-owner";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type CardRow = {
  id: string;
  display_name: string;
  title: string;
  status: string;
  public_token: string;
  handle?: string | null;
  qr_version: number;
  is_public: boolean;
  listed: boolean | null;
  searchable?: boolean | null;
  rubric_order?: unknown;
  rubric_labels?: unknown;
  item_zones?: unknown;
  photo_look?: string | null;
  photo_attachment_id: string | null;
  is_primary?: boolean | null;
  created_at: string;
  updated_at: string;
};

const CARD_COLUMNS =
  "id, display_name, title, status, public_token, qr_version, is_public, listed, photo_look, photo_attachment_id, created_at, updated_at";

const pendingUpserts = new Map<string, { timer: ReturnType<typeof setTimeout>; card: Card }>();
let hydrateChain: Promise<void> = Promise.resolve();
let hydratesLeft = 0;
let cardsHydrated = false;
const cardsHydratedListeners = new Set<() => void>();

function markCardsHydrated() {
  if (cardsHydrated) return;
  cardsHydrated = true;
  for (const listener of cardsHydratedListeners) listener();
}

/** True after the latest server pull has finished, including a failed one. */
export function getCardsHydrated() {
  return cardsHydrated;
}

export function subscribeCardsHydrated(listener: () => void) {
  cardsHydratedListeners.add(listener);
  return () => {
    cardsHydratedListeners.delete(listener);
  };
}

function isCardUuid(id: string) {
  return UUID_RE.test(id);
}

/** UUID id, draft status, and a public token. Leaves photo and items untouched. */
export function ensureCardIdentity(card: Card): Card {
  return {
    ...card,
    id: isCardUuid(card.id) ? card.id : crypto.randomUUID(),
    status: card.status ?? "draft",
    publicToken:
      card.publicToken && card.publicToken.length >= 16 ? card.publicToken : nanoid(PUBLIC_TOKEN_LENGTH),
    qrVersion: card.qrVersion && card.qrVersion > 0 ? card.qrVersion : 1,
  };
}

/** A card with a name is public. The photo is optional. */
export function statusForPublish(card: Card): CardStatus {
  if (card.status === "archived" || card.status === "suspended") return card.status;
  if (card.displayName.trim()) return "published";
  return "draft";
}

/** A name typed here stays when the server row is still blank. The last free slot's update can be rejected, and an empty server value must not erase it. */
function keptText(local: string, remote: string | null | undefined): string {
  const fromServer = remote ?? "";
  if (!fromServer.trim() && local.trim()) return local;
  return fromServer;
}

/** A newer local card keeps its value only when it has one. A missing local value must not erase the server. */
function keptField<T>(localNewer: boolean, local: T | undefined, remote: T | undefined): T | undefined {
  if (localNewer) return local ?? remote;
  return remote ?? local;
}

function overlayScalars(local: Card, row: CardRow): Card {
  const remotePhotoId = row.photo_attachment_id ?? undefined;
  const displayName = keptText(local.displayName, row.display_name);
  const title = keptText(local.title, row.title);
  const keptLocalText = displayName !== (row.display_name ?? "") || title !== (row.title ?? "");
  return {
    ...local,
    id: row.id,
    displayName,
    title,
    status: asCardStatus(row.status),
    publicToken: row.public_token,
    handle: row.handle?.trim().toLowerCase() || local.handle,
    qrVersion: row.qr_version,
    photoAttachmentId: remotePhotoId ?? local.photoAttachmentId,
    photo: remotePhotoId ? undefined : local.photo,
    listed: row.listed ?? local.listed,
    isPublic: row.is_public,
    searchable: row.searchable ?? local.searchable ?? true,
    rubricOrder: keptField(
      local.updatedAt > row.updated_at,
      local.rubricOrder,
      normalizeRubricOrder(row.rubric_order),
    ),
    rubricLabels: keptField(
      local.updatedAt > row.updated_at,
      local.rubricLabels,
      normalizeRubricLabels(row.rubric_labels),
    ),
    itemZones: keptField(
      local.updatedAt > row.updated_at,
      local.itemZones,
      normalizeItemZones(row.item_zones),
    ),
    hiddenZones: local.hiddenZones,
    photoLook: keptField(
      local.updatedAt > row.updated_at,
      local.photoLook,
      "photo_look" in row ? photoLookValue(row.photo_look) : undefined,
    ),
    createdAt: row.created_at,
    updatedAt: keptLocalText && local.updatedAt > row.updated_at ? local.updatedAt : row.updated_at,
  };
}

function shellFromRow(row: CardRow): Card {
  return {
    id: row.id,
    displayName: row.display_name,
    title: row.title,
    status: asCardStatus(row.status),
    publicToken: row.public_token,
    handle: row.handle?.trim().toLowerCase() || undefined,
    qrVersion: row.qr_version,
    photoAttachmentId: row.photo_attachment_id ?? undefined,
    listed: row.listed ?? undefined,
    isPublic: row.is_public,
    searchable: row.searchable ?? true,
    rubricOrder: normalizeRubricOrder(row.rubric_order),
    rubricLabels: normalizeRubricLabels(row.rubric_labels),
    itemZones: normalizeItemZones(row.item_zones),
    photoLook: photoLookValue(row.photo_look),
    contactItemIds: [],
    nextScanAddons: [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** A card without a valid date stays after the dated ones, in its local order. */
function createdTime(card: Card) {
  const time = Date.parse(card.createdAt);
  return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
}

/**
 * Order is fixed by creation date; is_primary never moves a card.
 * Server scalars win on the same id, except a blank server name.
 * A local card with no server row stays, so one that has not been saved yet is not lost.
 * It is dropped only when its id is in `deletedIds`: that one was removed on this device and must not be sent back.
 */
export function mergeCardScalars(local: Card[], remote: CardRow[], deletedIds?: ReadonlySet<string>): Card[] {
  const remoteById = new Map(remote.map((row) => [row.id, row]));
  const seen = new Set<string>();
  const next: Card[] = [];

  for (const card of local) {
    const row = remoteById.get(card.id);
    if (row) {
      seen.add(row.id);
      next.push(overlayScalars(card, row));
      continue;
    }
    if (deletedIds?.has(card.id)) continue;
    next.push(ensureCardIdentity(card));
  }

  const extras = remote
    .filter((row) => !seen.has(row.id))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  for (const row of extras) next.push(shellFromRow(row));
  return next.sort((a, b) => createdTime(a) - createdTime(b));
}

function sameRubricOrder(a?: string[], b?: string[]) {
  const left = a ?? [];
  const right = b ?? [];
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function sameRecord(a?: Record<string, string>, b?: Record<string, string>) {
  const left = a ?? {};
  const right = b ?? {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (left[key] !== right[key]) return false;
  }
  return true;
}

function scalarsEqual(a: Card, b: Card) {
  return (
    a.id === b.id &&
    a.displayName === b.displayName &&
    a.title === b.title &&
    a.status === b.status &&
    a.publicToken === b.publicToken &&
    a.handle === b.handle &&
    a.qrVersion === b.qrVersion &&
    a.photoAttachmentId === b.photoAttachmentId &&
    a.photo === b.photo &&
    a.listed === b.listed &&
    a.isPublic === b.isPublic &&
    (a.searchable !== false) === (b.searchable !== false) &&
    sameRubricOrder(a.rubricOrder, b.rubricOrder) &&
    sameRecord(a.rubricLabels, b.rubricLabels) &&
    sameRecord(a.itemZones, b.itemZones) &&
    a.photoLook === b.photoLook &&
    a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt
  );
}

async function currentAuthUser() {
  const supabase = createBrowserSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (!data.user) {
    if (error && error.name !== "AuthSessionMissingError") {
      console.error("[card-sync]", error.message);
    }
    return null;
  }
  return data.user;
}

async function currentUserId() {
  return (await currentAuthUser())?.id ?? null;
}

type LibraryOwner = { id: string; registered: boolean };

function readLibraryOwner(): LibraryOwner | null {
  try {
    const raw = localStorage.getItem(LIBRARY_OWNER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LibraryOwner;
    if (!parsed || typeof parsed.id !== "string" || typeof parsed.registered !== "boolean") return null;
    return parsed;
  } catch {
    return null;
  }
}

/** The local library was wiped on purpose. The next account must not be treated as a thief of it. */
export function forgetLibraryOwner() {
  try {
    localStorage.removeItem(LIBRARY_OWNER_KEY);
  } catch {
    // Private mode can block storage.
  }
}

function rememberLibraryOwner(id: string, registered: boolean) {
  try {
    localStorage.setItem(LIBRARY_OWNER_KEY, JSON.stringify({ id, registered }));
  } catch {
    // Private mode can block storage.
  }
}

/** A registered account's cards must not be glued onto whoever signs in next in this browser. */
function libraryIsSomeoneElse(ownerId: string) {
  const saved = readLibraryOwner();
  return Boolean(saved?.registered && saved.id !== ownerId);
}

async function dropLocalCards(ids: Set<string> | "all") {
  const { useAppStore } = await import("@/shared/store/app-store");
  const state = useAppStore.getState();
  const cards = ids === "all" ? [] : state.cards.filter((card) => !ids.has(card.id));
  const keptItems = new Set(cards.flatMap((card) => card.contactItemIds));
  const contactItems = ids === "all" ? [] : state.contactItems.filter((item) => keptItems.has(item.id));
  const currentCardIndex = cards.length === 0 ? 0 : Math.min(state.currentCardIndex, cards.length - 1);
  useAppStore.setState({ cards, contactItems, currentCardIndex });
}

/** Local session only. Used to drop a pull that started before sign-in. */
async function sessionUserId() {
  const { data } = await createBrowserSupabaseClient().auth.getSession();
  return data.session?.user?.id ?? null;
}

/** Another account owns this id, or this id is already the primary key. Any other unique conflict stays on the phone. */
function foreignCardWrite(error: { message: string; code?: string }) {
  if (error.code === "42501" || /row-level security/i.test(error.message)) return true;
  return error.code === "23505" && /cards_pkey/i.test(error.message);
}

/** Upsert scalar columns only. The avatar is `photo_attachment_id`, never the image bytes. */
export async function upsertCardScalars(edited: Card): Promise<"ok" | "foreign" | "skip"> {
  const card = heldCardWrite(edited);
  if (!card) return "ok";
  try {
    if (!isCardUuid(card.id)) return "skip";

    const ownerId = await currentUserId();
    if (!ownerId) return "skip";

    const supabase = createBrowserSupabaseClient();
    let handle = card.handle?.trim().toLowerCase() || null;
    let error: { message: string; code?: string; details?: string | null } | null = null;
    const omit = new Set<string>();
    const rememberHandle = async () => {
      const previous = card.handle?.trim().toLowerCase() || null;
      if (handle === previous) return;
      const savedHandle = handle;
      const { useAppStore } = await import("@/shared/store/app-store");
      useAppStore.setState({
        cards: useAppStore.getState().cards.map((entry) =>
          entry.id === card.id ? { ...entry, handle: savedHandle ?? undefined } : entry,
        ),
      });
    };
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const row: Record<string, unknown> = {
        id: card.id,
        owner_id: ownerId,
        display_name: card.displayName,
        title: card.title,
        status: statusForPublish(card),
        public_token: card.publicToken,
        handle,
        qr_version: card.qrVersion,
        is_public: true,
        listed: card.listed ?? true,
        rubric_order: card.rubricOrder ?? null,
        rubric_labels: card.rubricLabels ?? null,
        item_zones: card.itemZones ?? null,
        photo_look: card.photoLook ?? (card.photoAttachmentId || card.photo ? "shadow" : null),
        photo_attachment_id: card.photoAttachmentId ?? null,
        created_at: card.createdAt,
        updated_at: card.updatedAt,
      };
      for (const column of omit) delete row[column];
      const saved = await supabase.from("cards").upsert(row, { onConflict: "id", defaultToNull: false });
      error = saved.error;
      if (!error) {
        await rememberHandle();
        return "ok";
      }
      if (isHandleConflict(error)) {
        const base = slugFromName(card.displayName);
        if (!base) break;
        handle = codedHandle(base);
        continue;
      }
      if (/column|schema/i.test(error.message)) {
        const optional = ["item_zones", "rubric_labels", "rubric_order", "handle", "photo_look"];
        const missing = optional.filter((column) => new RegExp(column, "i").test(error?.message ?? ""));
        if (/handle/i.test(error.message)) {
          missing.push("rubric_order", "rubric_labels", "item_zones");
        }
        if (missing.length > 0) {
          for (const column of missing) omit.add(column);
          continue;
        }
      }
      break;
    }

    if (isHandleConflict(error)) {
      handle = null;
      const row: Record<string, unknown> = {
        id: card.id,
        owner_id: ownerId,
        display_name: card.displayName,
        title: card.title,
        status: statusForPublish(card),
        public_token: card.publicToken,
        handle,
        qr_version: card.qrVersion,
        is_public: true,
        listed: card.listed ?? true,
        rubric_order: card.rubricOrder ?? null,
        rubric_labels: card.rubricLabels ?? null,
        item_zones: card.itemZones ?? null,
        photo_look: card.photoLook ?? (card.photoAttachmentId || card.photo ? "shadow" : null),
        photo_attachment_id: card.photoAttachmentId ?? null,
        created_at: card.createdAt,
        updated_at: card.updatedAt,
      };
      for (const column of omit) delete row[column];
      const saved = await supabase.from("cards").upsert(row, { onConflict: "id", defaultToNull: false });
      error = saved.error;
      if (!error) {
        await rememberHandle();
        return "ok";
      }
    }

    if (error) {
      console.error("[card-sync] upsert failed", error.message);
      if (error.code === "AD301" && /card_tombstone/i.test(error.message)) {
        const { useAppStore } = await import("@/shared/store/app-store");
        useAppStore.getState().removeCard(card.id);
        return "skip";
      }
      if (foreignCardWrite(error)) return "foreign";
    }
    return "skip";
  } catch (error) {
    console.error("[card-sync] upsert failed", error);
    return "skip";
  }
}

/** Coalesce keystroke updates. The latest card object wins. */
export function scheduleCardUpsert(card: Card, options?: { pulse?: boolean }) {
  const previous = pendingUpserts.get(card.id);
  if (previous) clearTimeout(previous.timer);

  const pulse = options?.pulse !== false;
  const timer = setTimeout(() => {
    pendingUpserts.delete(card.id);
    void (async () => {
      const { useAppStore } = await import("@/shared/store/app-store");
      const live = useAppStore.getState().cards.find((entry) => entry.id === card.id) ?? card;
      await upsertCardScalars(live);
      if (!pulse) return;
      const { requestLiveQrPulse } = await import("@/shared/lib/live-qr-pulse");
      requestLiveQrPulse(card.id);
    })();
  }, UPSERT_DEBOUNCE_MS);

  pendingUpserts.set(card.id, { timer, card });
}

/** Writes Public/Private without the full upsert, which would otherwise keep the column default. */
export function writeCardListed(cardId: string, listed: boolean) {
  const pending = pendingUpserts.get(cardId);
  if (pending) pending.card = { ...pending.card, listed };
  const supabase = createBrowserSupabaseClient();
  void supabase
    .from("cards")
    .update({ listed })
    .eq("id", cardId)
    .then(({ error }) => {
      if (error) console.error("[card-sync] listed", error.message);
    });
}

function writeCardColumn(cardId: string, column: "rubric_labels" | "item_zones", value: Record<string, string> | null) {
  const pending = pendingUpserts.get(cardId);
  if (pending) {
    pending.card = {
      ...pending.card,
      ...(column === "rubric_labels"
        ? { rubricLabels: value ?? undefined }
        : { itemZones: value ?? undefined }),
    };
  }
  if (editHeld()) return;
  const supabase = createBrowserSupabaseClient();
  void supabase
    .from("cards")
    .update({ [column]: value })
    .eq("id", cardId)
    .then(({ error }) => {
      if (error && !new RegExp(column, "i").test(error.message)) {
        console.error(`[card-sync] ${column}`, error.message);
      }
    });
}

/** Writes a renamed section. A missing column must not block the rest of the card save. */
export function writeCardRubricLabels(cardId: string, rubricLabels: Record<string, string> | null) {
  writeCardColumn(cardId, "rubric_labels", rubricLabels);
}

/** Writes a row's section override. A missing column must not block the rest of the card save. */
export function writeCardItemZones(cardId: string, itemZones: Record<string, string> | null) {
  writeCardColumn(cardId, "item_zones", itemZones);
}

/** Writes rubric order. A missing column must not block the rest of the card save. */
export function writeCardRubricOrder(cardId: string, rubricOrder: string[] | null) {
  const pending = pendingUpserts.get(cardId);
  if (pending) pending.card = { ...pending.card, rubricOrder: rubricOrder ?? undefined };
  if (editHeld()) return;
  const supabase = createBrowserSupabaseClient();
  void supabase
    .from("cards")
    .update({ rubric_order: rubricOrder })
    .eq("id", cardId)
    .then(({ error }) => {
      if (error && !/rubric_order/i.test(error.message)) console.error("[card-sync] rubric order", error.message);
    });
}

/** Writes the search flag without the full upsert, so a missing column does not block every save. */
export function writeCardSearchable(cardId: string, searchable: boolean) {
  const pending = pendingUpserts.get(cardId);
  if (pending) pending.card = { ...pending.card, searchable };
  const supabase = createBrowserSupabaseClient();
  void supabase
    .from("cards")
    .update({ searchable })
    .eq("id", cardId)
    .then(({ error }) => {
      if (error) console.error("[card-sync] searchable", error.message);
    });
}

/** Drop one portfolio's queued write, so a deleted portfolio is not saved back. */
export function dropPendingCardUpsert(cardId: string) {
  const pending = pendingUpserts.get(cardId);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingUpserts.delete(cardId);
}

/** Drop queued writes. Used when signing into an existing account so the trial card is not copied over. */
export function dropPendingCardUpserts() {
  for (const pending of pendingUpserts.values()) clearTimeout(pending.timer);
  pendingUpserts.clear();
}

export function flushPendingUpserts() {
  for (const [id, pending] of pendingUpserts) {
    clearTimeout(pending.timer);
    pendingUpserts.delete(id);
    void upsertCardScalars(pending.card);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPendingUpserts();
  });
}

async function waitForPersist() {
  const { useAppStore } = await import("@/shared/store/app-store");
  if (useAppStore.persist.hasHydrated()) return;

  await new Promise<void>((resolve) => {
    if (useAppStore.persist.hasHydrated()) {
      resolve();
      return;
    }
    const unsubscribe = useAppStore.persist.onFinishHydration(() => {
      unsubscribe();
      resolve();
    });
    if (useAppStore.persist.hasHydrated()) {
      unsubscribe();
      resolve();
    }
  });
}

async function selectCardRows(
  supabase: ReturnType<typeof createBrowserSupabaseClient>,
  columns: string,
  ownerId: string,
) {
  const optional = ["is_primary", "item_zones", "rubric_labels", "rubric_order", "searchable", "handle", "photo_look"];
  let selected = columns;
  let loaded = await supabase.from("cards").select(selected).eq("owner_id", ownerId);
  for (let attempt = 0; attempt < optional.length && loaded.error; attempt += 1) {
    const message = loaded.error.message;
    if (!/column|schema/i.test(message)) break;
    const missing = optional.find((column) => new RegExp(column, "i").test(message) && selected.includes(column));
    if (!missing) break;
    selected = selected
      .split(", ")
      .filter((part) => part !== missing)
      .join(", ");
    loaded = await supabase.from("cards").select(selected).eq("owner_id", ownerId);
  }
  return loaded;
}

async function runHydrate() {
  await waitForPersist();
  const store = (await import("@/shared/store/app-store")).useAppStore;
  const { cards: localCards, contactItems: localItems } = store.getState();
  if (settleEditHold(Boolean(readPortfolio()), localCards, localItems, (restored) => store.setState(restored))) {
    noteHeldHydrate();
    if (!(await currentAuthUser())) return;
    const { hydrateNotes } = await import("@/shared/services/notes-sync");
    await hydrateNotes();
    const { armLiveQrPulse } = await import("@/shared/lib/live-qr-pulse");
    armLiveQrPulse();
    return;
  }

  const authUser = await currentAuthUser();
  if (!authUser) return;
  const ownerId = authUser.id;
  await sendUnsentEdit();

  const supabase = createBrowserSupabaseClient();
  const loaded = await selectCardRows(
    supabase,
    `${CARD_COLUMNS}, handle, searchable, rubric_order, rubric_labels, item_zones, is_primary`,
    ownerId,
  );
  if (loaded.error) {
    console.error("[card-sync] load failed", loaded.error.message);
    return;
  }
  const data = loaded.data;

  const remote = (data ?? []) as unknown as CardRow[];
  const { useAppStore } = await import("@/shared/store/app-store");
  // Sign-in can finish while this pull is in flight. Writing it would put the previous account's cards on the new one.
  if ((await sessionUserId()) !== ownerId) return;
  if (libraryIsSomeoneElse(ownerId)) await dropLocalCards("all");
  const local = useAppStore.getState().cards;
  const now = Date.now();
  const deleted = useAppStore.getState().deletedCards ?? [];
  const remoteIds = new Set(remote.map((row) => row.id));
  const merged = handlesForCards(
    mergeCardScalars(local, remote, forgottenCardIds(deleted, now)).map((card) => {
      const status = statusForPublish(card);
      return status === card.status ? card : { ...card, status };
    }),
  );
  const nextDeleted = pruneDeletedCards(deleted, now, remoteIds);
  const unchanged =
    merged.length === local.length && merged.every((card, index) => scalarsEqual(card, local[index]!));
  const deletedSame =
    nextDeleted.length === deleted.length &&
    nextDeleted.every((row, index) => row.id === deleted[index]?.id && row.deletedAt === deleted[index]?.deletedAt);

  if (!unchanged || !deletedSame) {
    const { currentCardIndex } = useAppStore.getState();
    const currentId = local[currentCardIndex]?.id;
    const kept = currentId ? merged.findIndex((card) => card.id === currentId) : -1;
    useAppStore.setState({
      ...(unchanged ? {} : kept >= 0 ? { cards: merged, currentCardIndex: kept } : { cards: merged }),
      ...(deletedSame ? {} : { deletedCards: nextDeleted }),
    });
  }

  const hasPortfolio = merged.some(
    (card) => card.displayName.trim().length > 0 || Boolean(card.photoAttachmentId),
  );
  if (hasPortfolio) {
    const { user } = useAppStore.getState();
    if (!user.onboarded) {
      useAppStore.setState({ user: { ...user, onboarded: true } });
    }
  }

  const remoteById = new Map(remote.map((row) => [row.id, row]));
  const toUpload = merged.filter((card) => {
    const row = remoteById.get(card.id);
    return (
      !row ||
      row.status !== card.status ||
      !row.is_public ||
      (row.display_name ?? "") !== card.displayName ||
      (row.title ?? "") !== card.title ||
      (row.photo_attachment_id ?? null) !== (card.photoAttachmentId ?? null) ||
      (Boolean(card.handle) && row.handle !== card.handle)
    );
  });
  const uploaded: { id: string; result: "ok" | "foreign" | "skip" }[] = [];
  for (const card of toUpload) {
    uploaded.push({ id: card.id, result: await upsertCardScalars(card) });
  }
  if ((await sessionUserId()) !== ownerId) return;
  const foreign = uploaded.filter((entry) => entry.result === "foreign").map((entry) => entry.id);
  if (foreign.length > 0) await dropLocalCards(new Set(foreign));
  rememberLibraryOwner(ownerId, authUser.is_anonymous !== true);

  const { hydrateCardItems } = await import("@/shared/services/card-items-sync");
  await hydrateCardItems();
  if ((await sessionUserId()) !== ownerId) return;

  const { migrateLocalMedia } = await import("@/shared/services/attachment-upload");
  await migrateLocalMedia();
  if ((await sessionUserId()) !== ownerId) return;

  useAppStore.getState().recoverFileRows();

  const { hydrateNotes } = await import("@/shared/services/notes-sync");
  await hydrateNotes();

  const { armLiveQrPulse } = await import("@/shared/lib/live-qr-pulse");
  armLiveQrPulse();
}

/**
 * Pull server scalars after a session exists. Safe to call more than once.
 * A call that arrives while a pull is running waits, then pulls again, so a
 * sign-in does not keep the previous account's result.
 */
export function hydrateCardsFromServer(): Promise<void> {
  hydratesLeft += 1;
  const run = hydrateChain.then(() => runHydrate()).catch((error) => {
    console.error("[card-sync] hydrate failed", error);
  });
  hydrateChain = run.then(() => {
    hydratesLeft -= 1;
    if (hydratesLeft === 0) markCardsHydrated();
  });
  return hydrateChain;
}
