export const WECHAT_SESSION_STORAGE_KEY = 'schedule.wechat.session';
export const WORKBENCH_GROUP_STORAGE_KEY = 'schedule.wechat.workbench.current-group';
export const WORKBENCH_CACHE_V1_PREFIX = 'schedule.wechat.workbench.cache.v1:';
export const WORKBENCH_CACHE_V2_PREFIX = 'schedule.wechat.workbench.cache.v2:';
export const WORKBENCH_GROUP_SNAPSHOT_V2_PREFIX = 'schedule.wechat.workbench.groups.v2:';
export const WORKBENCH_CALENDAR_CURSOR_PREFIX = 'schedule.wechat.workbench.calendar-cursor.v1:';
export const WORKBENCH_CONTACTS_PREFIX = 'schedule.wechat.workbench.contacts.v1:';
export const DIRECTORY_PREFERENCES_PREFIX = 'schedule.directory.preferences.v1:';
export const DIRECTORY_FACETS_PREFIX = 'schedule.directory.facets.v1:';
export const WORKBENCH_DISPLAY_PREFIX = 'schedule.wechat.workbench.display.v1:';

const privateBusinessPrefixes = [
  WORKBENCH_CACHE_V1_PREFIX,
  WORKBENCH_CACHE_V2_PREFIX,
  WORKBENCH_GROUP_SNAPSHOT_V2_PREFIX,
  WORKBENCH_CALENDAR_CURSOR_PREFIX,
  WORKBENCH_CONTACTS_PREFIX,
  DIRECTORY_PREFERENCES_PREFIX,
  DIRECTORY_FACETS_PREFIX,
  WORKBENCH_DISPLAY_PREFIX,
] as const;

export function clearWechatSessionStorage(): void {
  removeStorage(WECHAT_SESSION_STORAGE_KEY);
}

export function clearPrivateBusinessStorage(): void {
  clearRetiredProfileAvatarStorage();
  removeStorage(WORKBENCH_GROUP_STORAGE_KEY);
  for (const key of readStorageKeys()) {
    if (privateBusinessPrefixes.some((prefix) => key.startsWith(prefix))) removeStorage(key);
  }
}

export function clearPrivateBusinessStorageForGroup(ownerId: string, groupId: string): void {
  const prefix = `${WORKBENCH_CACHE_V2_PREFIX}${ownerId}:${groupId}:`;
  const cursorPrefix = `${WORKBENCH_CALENDAR_CURSOR_PREFIX}${ownerId}:${groupId}`;
  const directoryPrefix = `${DIRECTORY_PREFERENCES_PREFIX}${ownerId}:${groupId}:`;
  const contactsKey = `${WORKBENCH_CONTACTS_PREFIX}${ownerId}:${groupId}`;
  clearDirectoryFacets(ownerId, groupId);
  removeStorage(`${WORKBENCH_DISPLAY_PREFIX}${ownerId}:${groupId}`);
  for (const key of readStorageKeys()) {
    if (
      key.startsWith(prefix) ||
      key === cursorPrefix ||
      key === contactsKey ||
      key.startsWith(directoryPrefix)
    )
      removeStorage(key);
  }
  const selected = readStorage(WORKBENCH_GROUP_STORAGE_KEY);
  if (isRecord(selected) && selected['ownerId'] === ownerId && selected['groupId'] === groupId) {
    removeStorage(WORKBENCH_GROUP_STORAGE_KEY);
  }
}

export function clearDirectoryFacets(
  ownerId: string,
  groupId: string,
  mode?: 'internal' | 'employee',
): void {
  for (const kind of mode ? [mode] : ['internal', 'employee']) {
    removeStorage(`${DIRECTORY_FACETS_PREFIX}${ownerId}:${groupId}:${kind}`);
  }
}

let legacyStorageChecked = false;

export function clearLegacyWorkbenchStorage(): void {
  if (legacyStorageChecked) return;
  // No current code writes these retired formats. Scan once per process; retry
  // on the next launch if the platform storage API failed.
  legacyStorageChecked = true;
  for (const key of readStorageKeys()) {
    if (key.startsWith(WORKBENCH_CACHE_V1_PREFIX) || key.startsWith('schedule.profile.avatar.v1:'))
      removeStorage(key);
  }
}

export function readStorageKeys(): readonly string[] {
  try {
    const keys = wx.getStorageInfoSync().keys;
    return Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

function readStorage(key: string): unknown {
  try {
    return wx.getStorageSync(key);
  } catch {
    return undefined;
  }
}

function removeStorage(key: string): void {
  try {
    wx.removeStorageSync(key);
  } catch {
    // Storage cleanup is best effort, and callers still fail closed in memory.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// Remove only metadata from the retired photo feature; preserve files and all session/preferences.
function clearRetiredProfileAvatarStorage(): void {
  for (const key of readStorageKeys()) {
    if (key.startsWith('schedule.profile.avatar.v1:')) removeStorage(key);
  }
}
