// Whether a risky action goes on after its restore point could not be saved: the screen showing
// asks the user, and with no screen to ask the action stops.

export interface RestorePointQuestion {
  /** True once the user chose to go on without a restore point. */
  ask(): Promise<boolean>;
  /** Asks through `asker` until the returned call takes it back. */
  answerWith(asker: () => Promise<boolean>): () => void;
}

export function restorePointQuestion(): RestorePointQuestion {
  let current: (() => Promise<boolean>) | undefined;
  return {
    ask: () => (current ? current().catch(() => false) : Promise.resolve(false)),
    answerWith(asker) {
      current = asker;
      return () => {
        if (current === asker) current = undefined;
      };
    },
  };
}

/** The backend's answer when an action stopped for lack of its restore point. */
export const NO_RESTORE_POINT = "no_restore_point";

type Answer = Record<string, unknown> | undefined;

/** Calls `run`, and once more without the restore point when it stopped for lack of one and the
 *  user chose to go on. */
export async function goingOnWithout(
  run: (unprotected: boolean) => Promise<Answer>,
  ask: () => Promise<boolean>,
): Promise<Answer> {
  const answer = await run(false);
  if (answer?.error !== NO_RESTORE_POINT || !(await ask())) return answer;
  return run(true);
}

/** The settings an answer carries once the action went through. */
export function stateOf(answer: Answer): unknown {
  return answer?.ok === true ? answer.state : undefined;
}
