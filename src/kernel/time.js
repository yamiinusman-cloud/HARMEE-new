export const nowIso = () => new Date().toISOString();

export const addDaysIso = (days) =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
