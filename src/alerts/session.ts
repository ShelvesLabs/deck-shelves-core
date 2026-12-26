// The alerts of one account while they run: one timer for the earliest check, one check at a time
// and none while a game runs or the device sleeps; each check counted, judged and told, and the
// records written after it.
import { localClock, nextMidnight } from "../local-time";
import type { AppEvent, AppEventsPort, EnvironmentPort } from "../ports";
import { canonicalShelf } from "../shelves/canonical";
import type { FieldsInUse } from "../shelves/fields-in-use";
import type { ShelfReads } from "../shelves/reads";
import { baseline, type Judged, judge, type Kept } from "./changes";
import type { AlertChecker, AlertInputs, Checked } from "./check";
import { baselineNames, type Known, namerOf } from "./names";
import { type AccountRecords, EMPTY_RECORDS, pruned, type RecordBook } from "./records";
import {
  ALERT_LIMIT,
  type Alert,
  type AlertRequest,
  alertsOf,
  needsOnline,
  requestOf,
  signatureText,
  targetName,
  targetOf,
} from "./requests";
import { dueBook, type Next } from "./schedule";
import { type AlertToast, tell, type ToastPace } from "./telling";

type Doc = Record<string, unknown>;

const MINUTE = 60_000;
/** An online record is asked again past this age, so the alert reads it again then. */
const ONLINE_AGE = 6 * 60 * MINUTE;

export interface SessionOptions {
  readonly account: string;
  readonly book: RecordBook;
  readonly document: () => Doc | undefined;
  readonly environment: EnvironmentPort;
  readonly appEvents?: AppEventsPort;
  readonly checker: AlertChecker;
  readonly inputs: AlertInputs;
  readonly fieldsInUse?: Pick<FieldsInUse, "show" | "hide">;
  readonly online: () => boolean;
  readonly name: Known;
  readonly notify: (toast: AlertToast) => void;
  readonly pace: ToastPace;
  /** When the activation started. */
  readonly startedAt: number;
  /** The alerts enabled again since their last check, whose next check starts from the set. */
  readonly reenabled: Set<string>;
  /** Hears the records, the due alerts and the check in progress change. */
  readonly changed: () => void;
}

export interface Session {
  /** The document changed: the requests and signatures are read again. */
  refresh(): void;
  checkNow(id: string): void;
  records(): AccountRecords;
  clearHistory(): void;
  /** Whether an alert has been due for more than an hour. */
  behind(id: string, now: number): boolean;
  end(): void;
}

interface Planned {
  readonly request: AlertRequest;
  readonly signature: string;
  readonly reads: ShelfReads;
}

type Plan = ReadonlyMap<string, Planned>;

const planText = (plan: Plan) => JSON.stringify([...plan].map(([id, p]) => [id, p.signature]));

const nextDay = (environment: EnvironmentPort, now: number) =>
  nextMidnight(localClock(environment.clock), now);

const pastLimit = (seen: Checked) =>
  seen.total === undefined ? seen.ids.length >= ALERT_LIMIT : seen.total > ALERT_LIMIT;

// Why a check does not count: its state, or a set past what a check reads.
function notCounted(seen: Checked): { state: string; reason?: string } | undefined {
  if (seen.state !== "ready" && seen.state !== "empty")
    return seen.reason ? { state: seen.state, reason: seen.reason } : { state: seen.state };
  return pastLimit(seen) ? { state: "too_many" } : undefined;
}

// A check that does not count keeps the baseline; with none yet, the next one starts it.
function failedKept(kept: Kept | undefined, last: Kept["last"]): Kept {
  if (kept) return { ...kept, last };
  return { baseline: [], undecided: [], exits: [], signature: "", last, rebase: true };
}

const differs = (kept: Kept | undefined, signature: string) =>
  !kept || kept.signature !== signature || kept.rebase === true;

const nameOf = (alert: Alert, doc: Doc | undefined) =>
  alert.name || targetName(targetOf(doc, alert.target));

const exitsTold = (alert: Alert, judged: Judged) => (alert.leaving ? judged.exits : []);

const failed = (): Checked => ({ state: "error", ids: [], undecided: new Set() });

async function plannedOf(o: SessionOptions, doc: Doc | undefined, alert: Alert) {
  const request = requestOf(doc, alert);
  if (!request || (needsOnline(request) && !o.online())) return [];
  const text = signatureText(request, alert);
  const signature = o.environment.digest ? await o.environment.digest(text) : text;
  return [[alert.id, { request, signature, reads: o.inputs.reads(request) }] as const];
}

async function planOf(o: SessionOptions): Promise<Map<string, Planned>> {
  const doc = o.document();
  const enabled = alertsOf(doc).filter((a) => a.enabled !== false);
  const planned = await Promise.all(enabled.map((alert) => plannedOf(o, doc, alert)));
  return new Map(planned.flat());
}

export function alertSession(o: SessionOptions): Session {
  const { environment } = o;
  const now = () => environment.clock.now();
  let records: AccountRecords = EMPTY_RECORDS;
  let loaded = false;
  let ended = false;
  let plan: Plan = new Map();
  let running: { readonly id: string; readonly controller: AbortController } | undefined;
  let timer: (() => void) | undefined;
  let stopFollow: (() => void) | undefined;
  let suspended = false;
  let gameRunning = false;
  let generation = 0;
  const lastAt = (id: string) => records.alerts[id]?.last?.at ?? -Infinity;
  const due = dueBook({ startedAt: o.startedAt, lastAt });
  const write = () => void o.book.write(o.account, records);
  const keep = (id: string, kept: Kept) => {
    records = { ...records, alerts: { ...records.alerts, [id]: kept } };
  };

  // While due or checked, an alert's request counts as a shelf on show.
  function show(id: string) {
    const planned = plan.get(id);
    if (!planned) return;
    const { shelf, smart } = planned.request;
    o.fieldsInUse?.show(`alert:${id}`, canonicalShelf(shelf, smart ? "smart" : "shelf"));
  }

  function markDue(ids: Iterable<string>, at = now()) {
    for (const id of [...ids].filter((i) => plan.has(i))) due.mark(id, at);
    for (const id of due.dueNow(now())) show(id);
    arm();
  }

  const gameOn = () => gameRunning || environment.device?.read().gameRunning === true;
  const waiting = () => ended || running !== undefined || !loaded || suspended || gameOn();

  function act(next: Next) {
    if (!next) return;
    if ("id" in next) void check(next.id);
    else timer = environment.timers.set(next.wait, wake);
  }

  function arm() {
    timer?.();
    timer = undefined;
    if (!waiting()) act(due.next(now()));
  }

  function wake() {
    timer = undefined;
    markDue([]);
  }

  // An online alert reads its records again past their age; one on the clock at the day's start.
  function markAgain(id: string, planned: Planned) {
    if (needsOnline(planned.request)) due.mark(id, now() + ONLINE_AGE);
    if (planned.reads.time) due.mark(id, nextDay(environment, now()));
  }

  function afterCheck(id: string, planned: Planned | undefined) {
    due.drop(id);
    o.fieldsInUse?.hide(`alert:${id}`);
    if (planned) markAgain(id, planned);
    o.changed();
    arm();
  }

  function told(alert: Alert, judged: Judged, before: Kept | undefined, at: number) {
    const exits = exitsTold(alert, judged);
    if (judged.entries.length + exits.length === 0) return;
    const change = {
      alert: alert.id,
      name: nameOf(alert, o.document()),
      entries: judged.entries,
      exits,
    };
    const name = namerOf(o.name, before);
    const out = tell(records, change, { now: at, name, pace: o.pace });
    records = out.records;
    if (out.toast) o.notify(out.toast);
  }

  function counted(alert: Alert, planned: Planned, seen: Checked, at: number) {
    const kept = records.alerts[alert.id];
    const set = { set: seen.ids, undecided: seen.undecided };
    const again = o.reenabled.delete(alert.id);
    const judged =
      again || !kept || differs(kept, planned.signature)
        ? baseline(set, planned.signature, at)
        : judge(kept, set, at);
    const names = baselineNames(judged.kept.baseline, o.name, kept);
    keep(alert.id, { ...judged.kept, names });
    told(alert, judged, kept, at);
  }

  function settle(alert: Alert, planned: Planned, seen: Checked) {
    const at = now();
    const left = notCounted(seen);
    if (left) keep(alert.id, failedKept(records.alerts[alert.id], { at, ...left }));
    else counted(alert, planned, seen, at);
    write();
  }

  async function check(id: string) {
    const planned = plan.get(id);
    const alert = alertsOf(o.document()).find((a) => a.id === id);
    if (planned && alert) await run(alert, planned);
    else afterCheck(id, undefined);
  }

  async function run(alert: Alert, planned: Planned) {
    const { id } = alert;
    const mine = { id, controller: new AbortController() };
    running = mine;
    due.ran(now());
    o.changed();
    const before = records.alerts[id]?.baseline ?? [];
    const seen = await o.checker(planned.request, before, mine.controller.signal).catch(failed);
    if (running !== mine) return;
    running = undefined;
    settle(alert, planned, seen);
    afterCheck(id, planned);
  }

  // A check whose alert left the plan is cancelled and its result dropped.
  function dropRunning() {
    running?.controller.abort();
    running = undefined;
  }

  // An alert new to the plan, enabled again or whose request changed is due now; a changed one
  // past the gap too.
  function freshIds(next: Plan): string[] {
    const changed = [...next].filter(([id, p]) => differs(records.alerts[id], p.signature));
    for (const [id] of changed) due.force(id);
    const added = [...next.keys()].filter((id) => !plan.has(id) || o.reenabled.has(id));
    return [...changed.map(([id]) => id), ...added];
  }

  // The records of alerts gone from the document go.
  function prune() {
    const ids = new Set(alertsOf(o.document()).map((a) => a.id));
    const next = pruned(records, ids, now());
    if (Object.keys(next.alerts).length === Object.keys(records.alerts).length) return;
    records = next;
    write();
  }

  function follow(next: Plan) {
    if (planText(next) === planText(plan) && stopFollow) return;
    stopFollow?.();
    const reads = new Map([...next].map(([id, p]) => [id, p.reads]));
    stopFollow = reads.size ? o.inputs.follow(reads, (ids) => markDue(ids)) : undefined;
  }

  function apply(next: Plan) {
    const fresh = freshIds(next);
    due.keepOnly(new Set(next.keys()));
    if (running && !next.has(running.id)) dropRunning();
    follow(next);
    plan = next;
    prune();
    markDue(fresh);
    o.changed();
  }

  async function refresh() {
    const mine = ++generation;
    const next = await planOf(o);
    if (!ended && loaded && mine === generation) apply(next);
  }

  const launching = () =>
    [...plan].filter(([, p]) => p.reads.launches || p.reads.everything).map(([id]) => id);

  const EVENTS: Readonly<Partial<Record<AppEvent["kind"], () => void>>> = {
    suspend: () => {
      suspended = true;
    },
    resume: () => {
      suspended = false;
      markDue(plan.keys());
    },
    start: () => {
      gameRunning = true;
      markDue(launching());
    },
    stop: () => {
      gameRunning = false;
      markDue(launching());
    },
  };

  const unheard = o.appEvents?.subscribe((event) => {
    EVENTS[event.kind]?.();
    arm();
  });
  void o.book.read(o.account).then((read) => {
    if (ended) return;
    records = read;
    loaded = true;
    void refresh();
  });

  return {
    refresh: () => void refresh(),
    checkNow(id) {
      due.force(id);
      markDue([id]);
    },
    records: () => records,
    clearHistory() {
      records = { ...records, history: [] };
      write();
      o.changed();
    },
    behind: (id, at) => due.behind(id, at),
    end() {
      ended = true;
      dropRunning();
      timer?.();
      stopFollow?.();
      unheard?.();
      for (const id of plan.keys()) o.fieldsInUse?.hide(`alert:${id}`);
    },
  };
}
