import { directoryFacetSnapshotDecoder } from '@schedule/client-core';
import type { DirectoryFacetSnapshot, DirectoryKind } from '@schedule/contracts';
import { DIRECTORY_FACETS_PREFIX } from '../../../../platform/private-storage.js';

// Cache only the validated hierarchy. Entry cards, numbers, search strings
// and pagination cursors stay out of the persistent snapshot.
const lifetimeMs = 7 * 24 * 60 * 60 * 1000;
const maxCharacters = 160 * 1024;
const maxSnapshots = 4;

export interface FacetCacheScope {
  readonly key: string;
  readonly context: string;
}

export function facetCacheScope(
  ownerId: string,
  groupId: string,
  kind: DirectoryKind,
  signature: string,
): FacetCacheScope {
  return {
    key: `${DIRECTORY_FACETS_PREFIX}${ownerId}:${groupId}:${kind}`,
    context: JSON.stringify([signature, kind]),
  };
}

export function readFacetCache(scope: FacetCacheScope): DirectoryFacetSnapshot | undefined {
  try {
    const raw = wx.getStorageSync(scope.key);
    if (!raw) return undefined;
    if (typeof raw === 'string' && raw.length <= maxCharacters) {
      const value = JSON.parse(raw) as {
        context?: unknown;
        savedAt?: unknown;
        facets?: unknown;
      } | null;
      const now = Date.now();
      if (
        value?.context === scope.context &&
        typeof value.savedAt === 'number' &&
        Number.isFinite(value.savedAt) &&
        now >= value.savedAt &&
        now - value.savedAt < lifetimeMs
      ) {
        const decoded = directoryFacetSnapshotDecoder.safeDecode(value.facets);
        if (decoded.success) return decoded.data;
      }
    }
  } catch {
    // Missing and corrupt local storage both fall back to the live reader.
  }
  discard(scope.key);
  return undefined;
}

export function writeFacetCache(scope: FacetCacheScope, facets: DirectoryFacetSnapshot): void {
  try {
    const encoded = JSON.stringify({ context: scope.context, savedAt: Date.now(), facets });
    if (
      encoded.length > maxCharacters ||
      !directoryFacetSnapshotDecoder.safeDecode(facets).success
    ) {
      discard(scope.key);
      return;
    }
    const otherKeys = wx
      .getStorageInfoSync()
      .keys.filter(
        (key) =>
          typeof key === 'string' && key.startsWith(DIRECTORY_FACETS_PREFIX) && key !== scope.key,
      );
    wx.setStorageSync(scope.key, encoded);
    for (const key of otherKeys.slice(0, Math.max(0, otherKeys.length + 1 - maxSnapshots)))
      discard(key);
  } catch {
    // An unavailable quota must not replace or delay the live directory.
    discard(scope.key);
  }
}

function discard(key: string): void {
  try {
    wx.removeStorageSync(key);
  } catch {
    // Invalid data is never used even if physical removal fails.
  }
}
