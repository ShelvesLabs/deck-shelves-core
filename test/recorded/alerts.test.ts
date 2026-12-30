// The alerts of a document with both kinds of shelves: what each asks, its signature, what the
// request reads and what a check of it gives.
import { describe, expect, it } from "vitest";
import { alertChecker, readsOfRequest } from "../../src/alerts/check";
import { type Alert, alertsOf, requestOf, signatureText } from "../../src/alerts/requests";
import type { Doc } from "../../src/settings/values";
import { storedEntry } from "../../src/shelves/canonical";
import { startWorld } from "../support/cases";
import { likeRecorded, recordedFile, recordedInput, recordedText } from "../support/recorded";
import { settled } from "../support/settle";

const doc = recordedInput<{ document: Doc }>("both-kinds").document;

function start() {
  const { env, core } = startWorld({}, { current: () => doc as never, subscribe: () => () => {} });
  const check = alertChecker({
    resolver: core.shelves,
    broker: core.broker,
    fieldsInUse: core.fieldsInUse,
    document: () => doc,
  });
  return { env, core, check };
}

async function asked(alert: Alert) {
  const request = requestOf(doc, alert);
  if (!request) return { alert: alert.id, request: null };
  const { env, core, check } = start();
  const checked = await settled(env, check(request, [], new AbortController().signal));
  const reads = readsOfRequest(request, core.registry);
  await core.teardown();
  // The request as the two lists store it, which no reader sees the key order of.
  const stored = { shelf: storedEntry(request), smart: request.stored === "smart" };
  const signature = signatureText(request, alert);
  return { alert: alert.id, request: stored, signature, reads, checked };
}

describe("the alerts, as recorded", () => {
  it("ask, sign, read and check the same on each kind", async () => {
    const records = [];
    for (const alert of alertsOf(doc)) records.push(await asked(alert));
    const text = recordedText(likeRecorded("alerts", records));
    await expect(text).toMatchFileSnapshot(recordedFile("alerts"));
  });
});
