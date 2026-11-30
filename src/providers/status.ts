// The client's display statuses each status group holds.
const UPDATING = 6;
const DOWNLOADING = 7;
const VALIDATING = 5;
const INSTALLING = 3;
const RUNNING = 4;
const LAUNCHING = 1;
const UPDATE_PAUSED = 18;
const UPDATE_QUEUED = 19;
const DOWNLOAD_PAUSED = 22;
const DOWNLOAD_QUEUED = 23;
const READY_TO_INSTALL = 9;
const READY_TO_LAUNCH = 11;

export const STATUS_GROUPS: Readonly<Record<string, readonly number[]>> = {
  downloading: [UPDATING, DOWNLOADING, VALIDATING],
  queued: [UPDATE_QUEUED, UPDATE_PAUSED, DOWNLOAD_QUEUED, DOWNLOAD_PAUSED],
  installing: [INSTALLING],
  running: [RUNNING, LAUNCHING],
  launching: [LAUNCHING],
  reconfiguring: [UPDATING],
  validating: [VALIDATING],
  downloading_only: [DOWNLOADING, UPDATING],
  staging: [UPDATING],
  committing: [UPDATING],
  update_queued: [UPDATE_QUEUED],
  update_paused: [UPDATE_PAUSED],
  not_installed: [READY_TO_INSTALL],
  installed_idle: [READY_TO_LAUNCH],
};

export const groupsOf = (status: number): string[] =>
  Object.entries(STATUS_GROUPS)
    .filter(([, statuses]) => statuses.includes(status))
    .map(([group]) => group);
