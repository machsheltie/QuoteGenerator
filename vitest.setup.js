import { beforeEach } from "vitest";

// Quote drafts and history persist in localStorage (alc-93k). Each test starts
// with it empty so one test's draft never leaks into the next. Test files that
// run in the node environment have no localStorage.
beforeEach(() => {
  globalThis.localStorage?.clear();
});
