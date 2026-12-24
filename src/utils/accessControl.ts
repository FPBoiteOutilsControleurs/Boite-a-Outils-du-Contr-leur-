import { AccessControlEntry, AllowedAppsMap } from '../types';

export const ROOT_ADMIN_CONFIGS: readonly {
  email: string;
  displayName: string;
}[] = [
  { email: 'pirquinfabien@gmail.com', displayName: 'Fabien Pirquin' },
  { email: 'fabien.pirquin@inasep.be', displayName: 'Fabien Pirquin' },
] as const;

export const ROOT_ADMIN_EMAILS: readonly string[] = ROOT_ADMIN_CONFIGS.map(
  (c) => c.email
);

export const DEFAULT_ALL_APPS: AllowedAppsMap = {
  jtd: true,
  inasep: true,
  sitesnap: true,
  remarques: true,
  suiteprog: true,
  planning: true,
  todo: true,
  calendar: true,
  notes: true,
};

export const NO_APPS: AllowedAppsMap = {
  jtd: false,
  inasep: false,
  sitesnap: false,
  remarques: false,
  suiteprog: false,
  planning: false,
  todo: false,
  calendar: false,
  notes: false,
};

export function normalizeAccessEmail(email?: string | null): string {
  return (email ?? '').trim().toLowerCase();
}

export function isValidAccessEmail(email: string): boolean {
  const normalized = normalizeAccessEmail(email);
  return (
    normalized.length >= 3 &&
    normalized.length <= 254 &&
    /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)
  );
}

export function isRootAdminEmail(email?: string | null): boolean {
  const normalized = normalizeAccessEmail(email);
  return ROOT_ADMIN_EMAILS.includes(normalized);
}

export function isValidControllerUid(uid?: string | null): boolean {
  const clean = (uid ?? '').trim();
  return clean.length >= 1 && clean.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(clean);
}

export function isAccessEntryAuthorized(
  entry: AccessControlEntry | null,
  email?: string | null
): boolean {
  if (isRootAdminEmail(email)) return true;
  return Boolean(
    entry &&
      entry.enabled &&
      (entry.role === 'admin' || entry.role === 'controller')
  );
}

export function isAccessEntryAdmin(
  _entry: AccessControlEntry | null,
  email?: string | null
): boolean {
  return isRootAdminEmail(email);
}

export function computeAllowedApps(
  entry: AccessControlEntry | null,
  email?: string | null
): AllowedAppsMap {
  if (isRootAdminEmail(email)) {
    return {
      ...DEFAULT_ALL_APPS,
      suiteprog: entry ? entry.allowSuiteprog !== false : true,
    };
  }
  if (!entry || !entry.enabled) {
    return { ...NO_APPS };
  }
  return {
    jtd: Boolean(entry.allowJtd),
    inasep: Boolean(entry.allowInasep),
    sitesnap: Boolean(entry.allowSitesnap),
    remarques: entry.allowRemarques !== false,
    suiteprog: entry.allowSuiteprog !== false,
    planning: entry.allowPlanning !== false,
    todo: entry.allowTodo !== false,
    calendar: entry.allowCalendar !== false,
    notes: entry.allowNotes !== false,
  };
}
