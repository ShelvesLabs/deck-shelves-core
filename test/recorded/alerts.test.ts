// The alerts of a document with both kinds of shelves: what each asks, its signature, what the
// request reads and what a check of it gives.
import { describe, expect, it } from "vitest";
import { alertChecker, readsOfRequest } from "../../src/alerts/check";
import { type Alert, alertsOf, requestOf, signatureText } from "../../src/alerts/requests";
import type { Doc } from "../../src/settings/values";
import { startWorld } from "../support/cases";
import { recordedFile, recordedInput, recordedText } from "../support/recorded";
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
  return { alert: alert.id, request, signature: signatureText(request, alert), reads, checked };
}

describe("the alerts, as recorded", () => {
  it("ask, sign, read and check the same on each kind", async () => {
    const records = [];
    for (const alert of alertsOf(doc)) records.push(await asked(alert));
    await expect(recordedText(records)).toMatchFileSnapshot(recordedFile("alerts"));
  });
});
