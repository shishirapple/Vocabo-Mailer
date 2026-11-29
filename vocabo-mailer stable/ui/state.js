// Shared app state + navigation hooks (filled in by app.js).
export const state = {
  view: 'home',
  params: {},
  account: null,
  settings: null,
  deviceId: null,
  dirty: false,
  ui: {}, // per-view UI memory (filters, open panels, sort…)
};
export const nav = {
  go: () => {},
  refresh: () => {},
  refreshSidebar: () => {},
};
