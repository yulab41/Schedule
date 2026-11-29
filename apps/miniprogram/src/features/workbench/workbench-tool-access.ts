import type { ClientCapabilityResponse, GroupSummary } from '@schedule/contracts';

export const workbenchToolIds = [
  'groupSettings',
  'manualSchedule',
  'backfill',
  'leave',
  'duty',
  'schedulingConfig',
  'insights',
  'notificationSettings',
  'notifications',
  'exports',
  'qrVisitor',
  'visitorAccess',
  'platformAccounts',
  'externalDuty',
] as const;

export type WorkbenchToolId = (typeof workbenchToolIds)[number];

export type WorkbenchToolAccess = Readonly<
  Record<WorkbenchToolId, boolean> & {
    readonly calendarEvents: boolean;
    readonly accessSection: boolean;
    readonly groupSection: boolean;
    readonly hasAny: boolean;
    readonly informationSection: boolean;
  }
>;

export function createWorkbenchToolAccess(
  group: GroupSummary | undefined,
  capability: ClientCapabilityResponse,
  hasPlatformAccess = false,
): WorkbenchToolAccess {
  const coreEnabled = capability.global && capability.core;
  const hasGroup = coreEnabled && group !== undefined;
  const isDeveloperAdmin = hasGroup && group.role !== 'guest' && group.isDeveloperAdmin === true;
  const nonGuest = hasGroup && group.role !== 'guest';
  const canUsePlatformTools = nonGuest && (isDeveloperAdmin || hasPlatformAccess);
  const canUseGroupTools = nonGuest || isDeveloperAdmin;
  const canManage =
    isDeveloperAdmin || (nonGuest && (group.role === 'owner' || group.role === 'administrator'));

  const tools: Record<WorkbenchToolId, boolean> = {
    backfill: canManage,
    duty: canUseGroupTools && capability.workflows,
    exports: canManage && capability.insights,
    groupSettings: canUseGroupTools,
    insights: canUseGroupTools && capability.insights,
    qrVisitor: canManage && capability.organization,
    leave: canUseGroupTools && capability.workflows,
    manualSchedule: canManage,
    notificationSettings: canUseGroupTools && capability.externalMessages,
    notifications: canUseGroupTools && capability.insights,
    platformAccounts: canUsePlatformTools && capability.organization,
    externalDuty: canUsePlatformTools,
    schedulingConfig: canManage,
    visitorAccess: canManage && capability.insights,
  };
  const groupSection = [
    tools.groupSettings,
    tools.manualSchedule,
    tools.backfill,
    tools.leave,
    tools.duty,
    tools.schedulingConfig,
  ].some(Boolean);
  const informationSection = [
    tools.insights,
    tools.notificationSettings,
    tools.notifications,
    tools.exports,
  ].some(Boolean);
  const accessSection = [
    tools.qrVisitor,
    tools.visitorAccess,
    tools.platformAccounts,
    tools.externalDuty,
  ].some(Boolean);

  return Object.freeze({
    ...tools,
    calendarEvents: hasGroup && (group.role === 'guest' ? capability.guest : capability.insights),
    accessSection,
    groupSection,
    hasAny: groupSection || informationSection || accessSection,
    informationSection,
  });
}
