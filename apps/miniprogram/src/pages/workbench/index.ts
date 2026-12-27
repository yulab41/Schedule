import { createRuntimeAccountSecurityController } from '../../components/account-security/runtime.js';
import type { AccountSecurityData } from '../../components/account-security/controller.js';
import { getCalendarNameLayout } from '../../components/calendar/calendar-name-layout.js';
import {
  type DeferredListPanel,
  prepareDeferredListPanels,
  stopDeferredListRendering,
  syncDeferredListRendering,
} from '../../features/workbench/deferred-list-rendering.js';
import type {
  ScheduleEvent,
  CalendarChangesReadModel,
  CalendarDutyAssignment,
  CalendarReadModel,
  GroupSummary,
  HolidayReadModel,
} from '@schedule/contracts';
import {
  addBusinessMonths,
  addWeeks,
  getBusinessMonthOf,
  getWeekBusinessMonths,
  getWeekStartDate,
  retargetSelectedDateToMonth,
} from '@schedule/presentation-core';

import { buildInfo } from '../../platform/build-info.js';
import { subscribeCalendarChanges } from '../../platform/calendar-change-stream.js';
import {
  commitCalendarPeriodSwipe,
  finishCalendarPeriodShift,
  getAdjacentCalendarPeriodSlot,
  isCalendarPeriodSlot,
  mapCalendarPeriodRing,
  prepareCalendarPeriodChange,
  requestCalendarPeriodShift,
  takeQueuedCalendarPeriodShift,
  type CalendarPeriodPagerState,
  type CalendarPeriodSlot,
} from '../../components/calendar/calendar-period-pager.js';
import { isNurseCalendarGroup } from '../../features/workbench/nurse-duty-state.js';
import {
  reconcileShiftCardExpansion,
  toggleShiftCardExpansion,
  type ShiftCardExpansion,
} from '../../features/workbench/shift-card-expansion.js';
import {
  ClientCapabilityDisabledError,
  getClientCapabilitySnapshot,
  requireClientCapability,
} from '../../app/client-capability-store.js';
import {
  createRuntimeCalendarReadClient,
  createRuntimeCalendarPreferencesClient,
  createRuntimeGuestCalendarDisplaySettingsClient,
  createRuntimeInsightsReadClient,
  createRuntimeP9InsightsActionsClient,
  readRuntimePlatformMe,
} from '../../platform/client-core-calendar.js';
import {
  canUseWorkbenchOfflineFallback,
  clearWorkbenchGroupCaches,
  clearWorkbenchCalendarCache,
  confirmWorkbenchMonth,
  createWorkbenchReadClient,
  invalidateWorkbenchMonths,
  loadActiveThenAdjacent,
  readPersistentHolidays,
  readPersistentHolidayVersion,
  readWorkbenchCalendarCursor,
  readWorkbenchCache,
  readWorkbenchDisplay,
  readWorkbenchGroupSnapshot,
  readStoredWorkbenchGroupId,
  rememberWorkbenchDisplay,
  WORKBENCH_CACHE_TTL_MS,
  writeWorkbenchCalendarCursor,
  writeStoredWorkbenchGroupId,
  writeWorkbenchCache,
  writePersistentHolidays,
} from '../../platform/workbench-read.js';
import {
  awaitWechatSessionRecovery,
  getIdentityErrorMessage,
  getStoredWechatProfile,
  getStoredWechatToken,
  getWechatRequestAuthentication,
  getWechatSessionGeneration,
} from '../../platform/wechat-identity.js';
import {
  createNativePerformanceProbe,
  formatNativePerformanceEvidence,
  type NativePerformanceProbe,
} from '../../platform/performance-probe.js';
import { recordMiniTelemetryPerformance } from '../../platform/telemetry.js';
import { recordExportRenderStage } from '../../platform/export-render-diagnostics.js';
import {
  createMonthRing,
  createWorkbenchViewModel,
  formatDateLabel,
  formatMonthLabel,
  getAdjacentMonthSlot,
  getTodayBusinessDate,
  mergeCalendarShiftTypes,
  type MonthSlot,
  type WorkbenchFilters,
  type WorkbenchViewModel,
} from '../../features/workbench/workbench-model.js';
import {
  createWorkbenchToolAccess,
  type WorkbenchToolAccess,
  type WorkbenchToolId,
} from '../../features/workbench/workbench-tool-access.js';
import {
  createShiftEventCards,
  getShiftEventChangeChain,
  type ShiftEventCard,
} from '../../features/workbench/shift-event-model.js';

import {
  reconcileDetailExpansion,
  toggleDetailExpansion,
  type DetailExpansion,
} from '../../features/workbench/detail-expansion.js';
import { createPanelRingPatch } from '../../features/workbench/panel-patch.js';

type WorkbenchState = 'empty' | 'error' | 'loading' | 'offline' | 'ready';
type ShiftEventState = 'closed' | 'empty' | 'error' | 'loading' | 'ready';
type WorkbenchView = 'list' | 'month' | 'week';
const PRIMARY_WORKSPACES = ['calendar', 'directory', 'swap', 'profile', 'more'] as const;
type ActiveWorkspace = (typeof PRIMARY_WORKSPACES)[number];
type WorkspaceState = Readonly<Record<ActiveWorkspace, boolean>>;
type WorkspaceCountState = Readonly<Record<ActiveWorkspace, number>>;
type FilterField = '' | 'member' | 'role' | 'shift';
type FilterDropdownDirection = 'down' | 'up';

interface TapEvent {
  readonly currentTarget: { readonly dataset: Record<string, string | undefined> };
  readonly detail?: { readonly businessDate?: string; readonly checked?: boolean };
}

interface MonthChangeEvent {
  readonly detail: { readonly current: MonthSlot; readonly delta: number };
}

interface MonthSettledEvent {
  readonly detail: { readonly continues: boolean };
}

interface WorkflowCalendarChangedEvent {
  readonly detail: { readonly groupId?: string };
}

interface NotificationUnreadChangedEvent {
  readonly detail: { readonly unreadCount: number };
}

interface WorkspaceChangeEvent {
  readonly currentTarget: { readonly dataset: { readonly workspace?: string } };
}

interface SwiperFinishEvent {
  readonly detail: { readonly current: number };
}

interface FilterOption {
  readonly label: string;
  readonly selected: boolean;
  readonly value: string;
}

interface MonthReadResult {
  readonly context: string;
  readonly savedAt?: number;
  readonly calendar: CalendarReadModel;
  readonly holidays: HolidayReadModel;
  readonly offline: boolean;
  /** True only for a first-paint copy taken from storage before validation. */
  readonly prerendered?: boolean;
  /**
   * True when this month came from the persisted cache, which deliberately
   * drops `mobilePhone`. The viewed month is re-read to restore it.
   */
  readonly contactsIncomplete?: boolean;
}

type HolidayReader = (year: number) => Promise<HolidayReadModel>;

interface WorkbenchPageData extends AccountSecurityData {
  readonly calendarNameStyle: string;
  readonly compactEvents: boolean;
  readonly shiftCardExpansion: ShiftCardExpansion;
  readonly weekGridHeight: number;
  readonly activeWorkspace: ActiveWorkspace;
  readonly activeWorkspaceIndex: number;
  readonly activeFilterCount: number;
  readonly announcement: string;
  readonly buildLabel: string;
  readonly businessMonth: string;
  readonly canManageScheduleTools: boolean;
  readonly canOpenGroupSettings: boolean;
  readonly currentGroupId: string;
  readonly currentGroupIsDeveloperAdmin: boolean;
  readonly currentGroupName: string;
  readonly currentGroupRole: string;
  readonly currentGroupRoleKind: GroupSummary['role'];
  readonly currentGroupVersion: number;
  readonly canReLogin: boolean;
  readonly directoryPanelReady: boolean;
  readonly directoryContextRevision: number;
  readonly directoryPermissionContextReady: boolean;
  readonly errorMessage: string;
  readonly detailExpansion: DetailExpansion;
  readonly filterIconAnimating: boolean;
  readonly filterMembershipIds: readonly string[];
  readonly filterMemberOptions: readonly FilterOption[];
  readonly filterOpen: boolean;
  readonly filterDropdownDirection: FilterDropdownDirection;
  readonly filterOpenField: FilterField;
  readonly filterOnlyChanges: boolean;
  readonly filterRoleIds: readonly string[];
  readonly filterRoleOptions: readonly FilterOption[];
  readonly filterRoleSummary: string;
  readonly filterShiftTypeIds: readonly string[];
  readonly filterShiftTypeOptions: readonly FilterOption[];
  readonly filterShiftTypeSummary: string;
  readonly filterMemberSummary: string;
  readonly groupOpen: boolean;
  readonly groups: readonly GroupSummary[];
  readonly gridHeight: number;
  readonly groupMenuPortalStyle: string;
  readonly listPanels: readonly DeferredListPanel[];
  readonly listScrollTarget: string;
  readonly listSwiperCurrent: number;
  readonly locateIconAnimating: boolean;
  readonly monthLabel: string;
  readonly monthPanelHeights: readonly number[];
  readonly monthPanels: WorkbenchViewModel['monthPanels'];
  readonly notificationAnimating: boolean;
  readonly notificationSheetOpen: boolean;
  readonly notificationUnreadCount: number;
  readonly offlineNotice: string;
  readonly periodSwiperDuration: number;
  readonly performanceEvidence: string;
  readonly profileAnimating: boolean;
  readonly profilePanelReady: boolean;
  readonly profileRefreshRevision: number;
  readonly scrollTarget: string;
  readonly shellActionsStyle: string;
  readonly shellHeaderHeight: number;
  readonly shellHeaderStyle: string;
  readonly selectedDate: string;
  readonly selectedDetails: WorkbenchViewModel['selectedDetails'];
  readonly selectedLabel: string;
  readonly selectedCountLabel: string;
  readonly shiftEventCards: readonly ShiftEventCard[];
  readonly shiftEventErrorMessage: string;
  readonly shiftEventChangeChain: string;
  readonly shiftEventMeta: string;
  readonly shiftEventSheetOpen: boolean;
  readonly shiftEventState: ShiftEventState;
  readonly state: WorkbenchState;
  readonly accountSecurityReady: boolean;
  readonly viewMode: WorkbenchView;
  readonly weekPanels: WorkbenchViewModel['weekPanels'];
  readonly weekStart: string;
  readonly weekSwiperCurrent: number;
  readonly viewOptions: readonly WorkbenchView[];
  readonly workflowPanelsMounted: boolean;
  readonly workflowsEnabled: boolean;
  readonly workspaceGestureLocked: boolean;
  readonly workspaceAttachedCounts: WorkspaceCountState;
  readonly workspaceMounted: WorkspaceState;
  readonly workspacePreloadQueue: readonly ActiveWorkspace[];
  readonly workspaceReady: WorkspaceState;
  readonly workspaceReadyEventCounts: WorkspaceCountState;
  readonly workspaceRequestCounts: WorkspaceCountState;
  readonly workspaceViewportStyle: string;
  readonly toolAccess: WorkbenchToolAccess;
}

interface WorkbenchPageInstance {
  _weekHeightCache?: Map<string, number>;
  _weekLayoutSignature: string;
  _weekLayoutHeight: number;
  _calendarPreferenceSerial: number;
  _calendarViewInitialized: boolean;
  _reminderPending?: boolean;
  _openingWindowSerial?: number | undefined;
  _calendarExpiresAt?: number | undefined;
  _groupMonthShiftTypeId: string | null | undefined;
  _dutyTimer: ReturnType<typeof setTimeout> | undefined;
  _businessDate: string;
  _businessDateTimer: ReturnType<typeof setTimeout> | undefined;
  _notificationPollTimer: unknown;
  _notificationPollGeneration: number;
  _performanceDiagnosticsEnabled: boolean;
  _performanceProbe: NativePerformanceProbe | undefined;
  data: WorkbenchPageData;
  calendar: CalendarReadModel | undefined;
  holidays: HolidayReadModel | undefined;
  monthLocateTarget: string | undefined;
  monthRingSlot: MonthSlot;
  monthResources: Map<string, MonthReadResult>;
  /**
   * Bounded read cache that survives window pruning, so scrolling back to a month
   * that just left the prefetch window does not need another round trip.
   */
  monthCache: Map<string, MonthReadResult>;
  /** Holiday reads are per year and never change within a session. */
  holidayReads: Map<number, Promise<HolidayReadModel>>;
  /**
   * `<groupId>:<businessMonth>` keys already re-read to restore the mobile
   * numbers the persisted cache strips, so each month costs at most one.
   */
  contactsRefreshRequested: Set<string>;
  _calendarStreamStop?: (() => void) | undefined;
  _calendarStreamKey?: string | undefined;
  _calendarSyncTask?: object | undefined;
  _calendarSyncPending?: boolean | undefined;
  hasShown: boolean;
  isVisible: boolean;
  pendingListTarget: string | undefined;
  pendingScrollTarget: string | undefined;
  pendingWeekTarget: string | undefined;
  weekRingSlot: CalendarPeriodSlot;
  weekShiftTargetSlot: CalendarPeriodSlot | undefined;
  weekSwiperSlot: CalendarPeriodSlot;
  weekSteps: number;
  periodShiftActive: 'list' | 'week' | undefined;
  periodShiftCommitPending: boolean;
  periodShiftQueue: number;
  notificationRequestSerial: number;
  shiftEventAssignment: CalendarDutyAssignment | undefined;
  shiftEventRequestSerial: number;
  requestSerial: number;
  requestOwnerId: string | undefined;
  platformAccessCheck: { ownerId: string; generation: number; allowed: boolean } | undefined;
  selectComponent(selector: string):
    | {
        continueQueuedShift?(): void;
        finishPeriodShift?(): void;
        startProgrammaticShift?(delta: -1 | 1, targetHeight?: number): void;
      }
    | undefined;
  setData(patch: Partial<WorkbenchPageData>, callback?: () => void): void;
}

const client = createWorkbenchReadClient();
const guestDisplaySettingsClient = createRuntimeGuestCalendarDisplaySettingsClient(
  getStoredWechatToken,
  getWechatRequestAuthentication(),
);
const calendarPreferencesClient = createRuntimeCalendarPreferencesClient(
  getStoredWechatToken,
  getWechatRequestAuthentication(),
);
const calendarReadClient = createRuntimeCalendarReadClient(
  getStoredWechatToken,
  getWechatRequestAuthentication(),
);
const accountSecurity = createRuntimeAccountSecurityController();
const insightsReadClient = createRuntimeInsightsReadClient(
  getStoredWechatToken,
  getWechatRequestAuthentication(),
);
const notificationClient = createRuntimeP9InsightsActionsClient(
  getStoredWechatToken,
  getWechatRequestAuthentication(),
);
const NOTIFICATION_POLL_INTERVAL_MS = 60_000;
const today = getTodayBusinessDate();
const initialMonth = today.slice(0, 7);

Page({
  ...accountSecurity.methods,
  data: {
    calendarNameStyle: getCalendarNameLayout().style,
    compactEvents: false,
    shiftCardExpansion: reconcileShiftCardExpansion(undefined, [], []),
    weekGridHeight: 112,
    ...accountSecurity.data,
    activeWorkspace: 'calendar' as ActiveWorkspace,
    activeWorkspaceIndex: 0,
    activeFilterCount: 0,
    announcement: '',
    buildLabel: buildInfo.buildLabel,
    businessMonth: initialMonth,
    canManageScheduleTools: false,
    canOpenGroupSettings: false,
    currentGroupId: '',
    currentGroupIsDeveloperAdmin: false,
    currentGroupName: '正在读取群组',
    currentGroupRole: '',
    currentGroupRoleKind: 'member' as GroupSummary['role'],
    currentGroupVersion: 0,
    canReLogin: false,
    directoryPanelReady: false,
    directoryContextRevision: 0,
    directoryPermissionContextReady: false,
    errorMessage: '',
    detailExpansion: reconcileDetailExpansion(undefined, [], []),
    filterIconAnimating: false,
    filterMembershipIds: [],
    filterMemberOptions: [],
    filterOpen: false,
    filterDropdownDirection: 'down' as FilterDropdownDirection,
    filterOpenField: '' as FilterField,
    filterOnlyChanges: false,
    filterRoleIds: [],
    filterRoleOptions: [],
    filterRoleSummary: '全部岗位',
    filterShiftTypeIds: [],
    filterShiftTypeOptions: [],
    filterShiftTypeSummary: '全部班种',
    filterMemberSummary: '全部成员',
    groupOpen: false,
    groups: [],
    gridHeight: 270,
    groupMenuPortalStyle: 'top:42px;left:12px;',
    listPanels: [],
    listScrollTarget: '',
    listSwiperCurrent: 1,
    locateIconAnimating: false,
    monthLabel: formatMonthLabel(initialMonth),
    monthPanelHeights: [270, 270, 270],
    monthPanels: [],
    notificationAnimating: false,
    notificationSheetOpen: false,
    notificationUnreadCount: 0,
    offlineNotice: '',
    periodSwiperDuration: 260,
    performanceEvidence: '',
    profileAnimating: false,
    profilePanelReady: false,
    profileRefreshRevision: 0,
    scrollTarget: '',
    shellActionsStyle: 'right:10px;top:16px;bottom:auto;',
    shellHeaderHeight: 64,
    shellHeaderStyle: 'height:64px;min-height:64px;padding-top:8px;padding-right:102px;',
    selectedDate: today,
    selectedDetails: [],
    selectedLabel: formatDateLabel(today),
    selectedCountLabel: '0 个班种',
    shiftEventCards: [],
    shiftEventChangeChain: '',
    shiftEventErrorMessage: '',
    shiftEventMeta: '',
    shiftEventSheetOpen: false,
    shiftEventState: 'closed' as ShiftEventState,
    state: 'loading' as WorkbenchState,
    accountSecurityReady: false,
    viewMode: 'month' as const,
    weekPanels: [],
    weekStart: getWeekStartDate(today),
    weekSwiperCurrent: 1,
    viewOptions: ['month', 'week', 'list'],
    workflowPanelsMounted: false,
    workflowsEnabled: false,
    workspaceGestureLocked: false,
    workspaceAttachedCounts: {
      calendar: 1,
      directory: 0,
      more: 1,
      profile: 0,
      swap: 0,
    },
    workspaceMounted: {
      calendar: true,
      directory: false,
      more: true,
      profile: false,
      swap: false,
    },
    workspacePreloadQueue: [],
    workspaceReady: {
      calendar: false,
      directory: false,
      more: true,
      profile: false,
      swap: false,
    },
    workspaceReadyEventCounts: {
      calendar: 1,
      directory: 0,
      more: 1,
      profile: 0,
      swap: 0,
    },
    workspaceRequestCounts: {
      calendar: 0,
      directory: 0,
      more: 0,
      profile: 0,
      swap: 0,
    },
    workspaceViewportStyle: 'top:64px;height:calc(100vh - 134px);',
    toolAccess: createWorkbenchToolAccess(undefined, getClientCapabilitySnapshot()),
  } satisfies WorkbenchPageData,

  calendar: undefined,
  holidays: undefined,
  monthLocateTarget: undefined,
  monthRingSlot: 1,
  monthResources: new Map<string, MonthReadResult>(),
  monthCache: new Map<string, MonthReadResult>(),
  holidayReads: new Map<number, Promise<HolidayReadModel>>(),
  contactsRefreshRequested: new Set<string>(),
  hasShown: false,
  isVisible: true,
  pendingListTarget: undefined,
  pendingScrollTarget: undefined,
  pendingWeekTarget: undefined,
  weekRingSlot: 1,
  weekShiftTargetSlot: undefined,
  weekSwiperSlot: 1,
  weekSteps: 0,
  periodShiftActive: undefined,
  periodShiftCommitPending: false,
  periodShiftQueue: 0,
  requestSerial: 0,
  requestOwnerId: undefined,
  platformAccessCheck: undefined,
  notificationRequestSerial: 0,
  shiftEventAssignment: undefined,
  shiftEventRequestSerial: 0,
  _notificationPollTimer: undefined,
  _notificationPollGeneration: 0,
  _performanceDiagnosticsEnabled: false,
  _performanceProbe: undefined,
  _businessDate: today,
  _businessDateTimer: undefined,
  _groupMonthShiftTypeId: undefined,
  _calendarPreferenceSerial: 0,
  _calendarViewInitialized: false,
  _weekLayoutSignature: '',
  _weekLayoutHeight: 112,
  _dutyTimer: undefined,

  onLoad(this: WorkbenchPageInstance, options: { readonly performance?: string } = {}): void {
    this.isVisible = true;
    this._businessDate = getTodayBusinessDate();
    this.setData({
      businessMonth: this._businessDate.slice(0, 7),
      selectedDate: this._businessDate,
      selectedLabel: formatDateLabel(this._businessDate),
      weekStart: getWeekStartDate(this._businessDate),
    });
    this._performanceDiagnosticsEnabled = options.performance === '1';
    this._performanceProbe = createNativePerformanceProbe();
    this._performanceProbe.start('core-ready');
    this.setData(createShellLayoutPatch());
    void loadWorkbenchWithCapability(this);
  },

  onReady(this: WorkbenchPageInstance): void {
    accountSecurity.initialize.call(this);
    this._reminderPending = true;
    this.setData({ accountSecurityReady: true }, () => {
      checkReminderAfterLoad(this);
    });
  },

  onResize(this: WorkbenchPageInstance): void {
    this.setData(createShellLayoutPatch());
    refreshView(this);
  },

  onShow(this: WorkbenchPageInstance): void {
    this.isVisible = true;
    if (
      this.requestOwnerId !== getStoredWechatProfile()?.id ||
      (this._calendarExpiresAt !== undefined && Date.now() >= this._calendarExpiresAt)
    ) {
      clearWorkbenchAccess(this);
    }
    this.setData({ shiftCardExpansion: reconcileShiftCardExpansion(undefined, [], []) });
    refreshView(this);
    syncBusinessDate(this);
    scheduleBusinessDateRefresh(this);
    startNotificationPolling(this);
    const isInitialShow = !this.hasShown;
    this.hasShown = true;
    if (!isInitialShow) {
      this._performanceProbe?.start('foreground-ready');
      this.setData({ profileRefreshRevision: this.data.profileRefreshRevision + 1 });
      if (this.data.activeWorkspace === 'more') void refreshPlatformToolAccess(this);
    }
    if (!isInitialShow) void loadWorkbenchWithCapability(this, { forceRefresh: true });
  },

  onHide(this: WorkbenchPageInstance): void {
    this.isVisible = false;
    stopDeferredListRendering(this);
    stopCalendarStream(this);
    this._calendarPreferenceSerial += 1;
    stopDutyRefresh(this);
    if (this.data.currentGroupRoleKind === 'guest') resetCalendarContext(this);
    stopBusinessDateRefresh(this);
    stopNotificationPolling(this);
    this.notificationRequestSerial += 1;
    this.requestSerial += 1;
    invalidateShiftEventRequest(this);
    this.setData({
      filterOpen: false,
      groupOpen: false,
      notificationSheetOpen: false,
      ...emptyShiftEventDataPatch(),
    });
  },

  onUnload(this: WorkbenchPageInstance): void {
    accountSecurity.dispose.call(this);
    this.isVisible = false;
    stopDeferredListRendering(this);
    stopCalendarStream(this);
    this._calendarPreferenceSerial += 1;
    stopDutyRefresh(this);
    if (this.data.currentGroupRoleKind === 'guest') resetCalendarContext(this);
    stopBusinessDateRefresh(this);
    stopNotificationPolling(this);
    this.notificationRequestSerial += 1;
    this.requestSerial += 1;
    invalidateShiftEventRequest(this);
  },

  handleGroupToggle(this: WorkbenchPageInstance): void {
    this.setData({ groupOpen: !this.data.groupOpen, filterOpen: false, filterOpenField: '' });
  },

  handleGroupSelect(this: WorkbenchPageInstance, event: TapEvent): void {
    const today = getTodayBusinessDate();
    const initialMonth = today.slice(0, 7);
    const groupId = event.currentTarget.dataset.groupId;
    if (groupId === undefined || groupId === this.data.currentGroupId) {
      this.setData({ groupOpen: false });
      return;
    }
    const ownerId = getStoredWechatProfile()?.id;
    if (ownerId === undefined) return;
    const selectedGroup = this.data.groups.find((group) => group.id === groupId);
    const toolAccess = createWorkbenchToolAccess(
      selectedGroup,
      getClientCapabilitySnapshot(),
      hasPlatformToolAccess(this),
    );
    if (selectedGroup === undefined) return;
    const activeWorkspace = selectedGroup.role === 'guest' ? 'calendar' : this.data.activeWorkspace;
    this.requestSerial += 1;
    resetCalendarContext(this, true);
    stopNotificationPolling(this);
    writeStoredWorkbenchGroupId(ownerId, groupId);
    this.calendar = undefined;
    this.holidays = undefined;
    this.monthRingSlot = 1;
    this.weekRingSlot = 1;
    this.weekShiftTargetSlot = undefined;
    this.weekSwiperSlot = 1;
    this.weekSteps = 0;
    this.monthResources.clear();
    this.notificationRequestSerial += 1;
    invalidateShiftEventRequest(this);
    this.setData({
      activeWorkspace,
      activeWorkspaceIndex: PRIMARY_WORKSPACES.indexOf(activeWorkspace),
      workspacePreloadQueue: [],
      activeFilterCount: 0,
      businessMonth: initialMonth,
      canManageScheduleTools: toolAccess.manualSchedule,
      canOpenGroupSettings: toolAccess.groupSettings,
      currentGroupId: groupId,
      currentGroupIsDeveloperAdmin: selectedGroup?.isDeveloperAdmin === true,
      currentGroupName: selectedGroup?.name ?? '正在读取群组',
      currentGroupRole: selectedGroup === undefined ? '' : formatRole(selectedGroup),
      currentGroupRoleKind: selectedGroup?.role ?? 'member',
      currentGroupVersion: selectedGroup?.version ?? 0,
      directoryPermissionContextReady: selectedGroup !== undefined,
      filterMembershipIds: [],
      filterMemberSummary: '全部成员',
      filterOpenField: '',
      filterOnlyChanges: false,
      filterRoleIds: [],
      filterRoleSummary: '全部岗位',
      filterShiftTypeIds: [],
      filterShiftTypeSummary: '全部班种',
      groupOpen: false,
      notificationSheetOpen: false,
      notificationUnreadCount: 0,
      ...emptyShiftEventDataPatch(),
      selectedDate: today,
      selectedLabel: formatDateLabel(today),
      toolAccess,
      weekStart: getWeekStartDate(today),
      workflowPanelsMounted: toolAccess.leave,
    });
    startNotificationPolling(this);
    void loadWorkbenchWithCapability(this);
  },

  handleOpenGroupSettings(this: WorkbenchPageInstance): void {
    navigateGroupTool(
      this,
      'groupSettings',
      '/subpackages/organization/pages/group-settings/index',
    );
  },

  handleViewChange(this: WorkbenchPageInstance, event: TapEvent): void {
    const view = event.currentTarget.dataset.view;
    if (view !== 'month' && view !== 'week' && view !== 'list') return;
    this._calendarViewInitialized = true;
    const nextView = view as WorkbenchView;
    const previousView = this.data.viewMode;
    if (nextView === previousView) return;
    this.setData({ shiftCardExpansion: reconcileShiftCardExpansion(undefined, [], []) });
    const nextWeekStart =
      nextView === 'week' ? getWeekStartDate(this.data.selectedDate) : this.data.weekStart;
    const period = {
      businessMonth: this.data.businessMonth,
      selectedDate: this.data.selectedDate,
      weekStart: nextWeekStart,
    };
    this.monthRingSlot = 1;
    this.weekRingSlot = 1;
    this.weekShiftTargetSlot = undefined;
    this.weekSwiperSlot = 1;
    this.weekSteps = 0;
    this.periodShiftActive = undefined;
    this.periodShiftCommitPending = false;
    this.periodShiftQueue = 0;
    applyChangedViewPatch(this, {
      ...createViewPatch(this, period, false, nextView),
      announcement:
        nextView === 'month' ? '已切换到月视图。' : `${nextView === 'week' ? '周' : '列表'}视图。`,
      filterOpen: false,
      filterOpenField: '',
      listSwiperCurrent: 1,
      locateIconAnimating: false,
      periodSwiperDuration: 260,
      viewMode: nextView,
      weekStart: nextWeekStart,
      weekSwiperCurrent: 1,
    });
    if (nextView === 'week' || previousView === 'week') void refreshWorkbenchWindow(this);
  },

  handleShiftCardToggle(this: WorkbenchPageInstance, event: TapEvent): void {
    if (!isNurseCalendarGroup(this.data.currentGroupName)) return;
    const key = event.currentTarget.dataset.key;
    if (!key) return;
    this.setData({
      shiftCardExpansion: toggleShiftCardExpansion(this.data.shiftCardExpansion, key),
    });
  },

  handleFilterToggle(this: WorkbenchPageInstance): void {
    this.setData(
      {
        filterIconAnimating: false,
        filterOpen: true,
        filterOpenField: '',
        groupOpen: false,
      },
      () => {
        this.setData({ filterIconAnimating: true });
      },
    );
  },

  handleFilterClose(this: WorkbenchPageInstance): void {
    this.setData({ announcement: '已关闭筛选。', filterOpen: false, filterOpenField: '' });
  },

  handleFilterApply(this: WorkbenchPageInstance): void {
    this.setData({ announcement: '已应用排班筛选。', filterOpen: false, filterOpenField: '' });
  },

  handleFilterSheetBackgroundTap(this: WorkbenchPageInstance): void {
    if (this.data.filterOpenField !== '') this.setData({ filterOpenField: '' });
  },

  handleFilterFieldToggle(this: WorkbenchPageInstance, event: TapEvent): void {
    const field = event.currentTarget.dataset.field;
    if (field !== 'member' && field !== 'role' && field !== 'shift') return;
    if (this.data.filterOpenField === field) {
      this.setData({ filterOpenField: '' });
      return;
    }
    this.setData(
      {
        filterDropdownDirection: field === 'member' ? 'up' : 'down',
        filterOpenField: field,
      },
      () => resolveFilterDropdownDirection(this, field),
    );
  },

  handleFilterClear(this: WorkbenchPageInstance): void {
    this.setData(
      {
        activeFilterCount: 0,
        announcement: '已清除全部筛选。',
        filterMembershipIds: [],
        filterMemberOptions: setSelectedOptions(this.data.filterMemberOptions, []),
        filterMemberSummary: '全部成员',
        filterOpenField: '',
        filterOnlyChanges: false,
        filterRoleIds: [],
        filterRoleOptions: setSelectedOptions(this.data.filterRoleOptions, []),
        filterRoleSummary: '全部岗位',
        filterShiftTypeIds: [],
        filterShiftTypeOptions: setSelectedOptions(this.data.filterShiftTypeOptions, []),
        filterShiftTypeSummary: '全部班种',
      },
      () => refreshView(this),
    );
  },

  handleOnlyChangesToggle(this: WorkbenchPageInstance): void {
    this.setData({ filterOnlyChanges: !this.data.filterOnlyChanges }, () => {
      syncFilterPresentation(this);
      refreshView(this);
    });
  },

  handleFilterOptionToggle(this: WorkbenchPageInstance, event: TapEvent): void {
    const kind = event.currentTarget.dataset.kind;
    const value = event.currentTarget.dataset.value;
    if (value === undefined) return;
    if (kind === 'role') toggleFilterOption(this, 'filterRoleIds', 'filterRoleOptions', value);
    else if (kind === 'shift') {
      toggleFilterOption(this, 'filterShiftTypeIds', 'filterShiftTypeOptions', value);
    } else if (kind === 'member') {
      toggleFilterOption(this, 'filterMembershipIds', 'filterMemberOptions', value);
    } else return;
  },

  handleMonthChange(this: WorkbenchPageInstance, event: MonthChangeEvent): void {
    const today = getTodayBusinessDate();
    const locateTarget = this.monthLocateTarget;
    const businessMonth =
      locateTarget ?? addBusinessMonths(this.data.businessMonth, event.detail.delta);
    this.monthLocateTarget = undefined;
    const selectedDate =
      locateTarget === undefined
        ? retargetSelectedDateToMonth(this.data.selectedDate, businessMonth)
        : today;
    const period = {
      businessMonth,
      selectedDate,
      weekStart: getWeekStartDate(`${businessMonth}-01`),
    };
    this.monthRingSlot = event.detail.current;
    const viewPatch = createViewPatch(this, period);
    const finalPatch: Partial<WorkbenchPageData> = {
      ...viewPatch,
      ...period,
      announcement:
        locateTarget !== undefined
          ? '已定位到今天。'
          : event.detail.delta < 0
            ? '已切换到上个月。'
            : '已切换到下个月。',
    };
    applyChangedViewPatch(this, finalPatch, () => {
      const month = this.selectComponent('#workbench-month');
      if (month?.finishPeriodShift !== undefined) month.finishPeriodShift();
      else finishMonthShift(this, false);
    });
  },

  handleMonthSettled(this: WorkbenchPageInstance, event: MonthSettledEvent): void {
    finishMonthShift(this, event.detail.continues);
  },

  handleWeekChange(this: WorkbenchPageInstance, event: TapEvent): void {
    const delta = event.currentTarget.dataset.delta === '-1' ? -1 : 1;
    startPeriodSwiper(this, 'week', delta);
  },

  handleListMonthChange(this: WorkbenchPageInstance, event: TapEvent): void {
    const delta = event.currentTarget.dataset.delta === '-1' ? -1 : 1;
    startPeriodSwiper(this, 'list', delta);
  },

  handleLocateToday(this: WorkbenchPageInstance): void {
    const today = getTodayBusinessDate();
    const initialMonth = today.slice(0, 7);
    const targetWeekStart = getWeekStartDate(today);
    this.setData(
      {
        announcement: this.data.viewMode === 'week' ? '已定位到本周。' : '已定位到今天。',
        locateIconAnimating: false,
        scrollTarget: '',
      },
      () => {
        this.setData({ locateIconAnimating: true });
      },
    );

    if (this.data.viewMode === 'month' && this.data.businessMonth !== initialMonth) {
      this.monthLocateTarget = initialMonth;
      const direction: -1 | 1 = initialMonth < this.data.businessMonth ? -1 : 1;
      startLocateTransition(this, 'month', direction, {
        businessMonth: initialMonth,
        selectedDate: today,
        weekStart: targetWeekStart,
      });
      return;
    }
    if (this.data.viewMode === 'week' && this.data.weekStart !== targetWeekStart) {
      this.pendingWeekTarget = targetWeekStart;
      startLocateTransition(this, 'week', targetWeekStart < this.data.weekStart ? -1 : 1, {
        businessMonth: initialMonth,
        selectedDate: today,
        weekStart: targetWeekStart,
      });
      return;
    }
    if (this.data.viewMode === 'list' && this.data.businessMonth !== initialMonth) {
      this.pendingListTarget = initialMonth;
      this.pendingScrollTarget = `list-day-${today}`;
      startLocateTransition(this, 'list', initialMonth < this.data.businessMonth ? -1 : 1, {
        businessMonth: initialMonth,
        selectedDate: today,
        weekStart: targetWeekStart,
      });
      return;
    }
    applyTodayLocation(this);
  },

  handleCalendarNav(this: WorkbenchPageInstance): void {
    if (this.data.activeWorkspace !== 'calendar') {
      activatePrimaryWorkspace(this, 'calendar');
      return;
    }
    this.setData({ scrollTarget: '' }, () => {
      this.setData({ scrollTarget: 'workbench-content-top' });
    });
  },

  handleWeekSwiperFinish(this: WorkbenchPageInstance, event: SwiperFinishEvent): void {
    handleCircularWeekSwiperFinish(this, event.detail.current);
  },

  handleWeekSwiperChange(this: WorkbenchPageInstance, event: SwiperFinishEvent): void {
    const state = readCircularWeekPagerState(this);
    if (!prepareCalendarPeriodChange(state, event.detail.current)) return;
    writeCircularWeekPagerState(this, state);
  },

  handleListSwiperFinish(this: WorkbenchPageInstance, event: SwiperFinishEvent): void {
    const delta = getSwiperDelta(event.detail.current);
    if (delta === 0 || this.periodShiftCommitPending) return;
    const target = this.pendingListTarget;
    this.pendingListTarget = undefined;
    this.periodShiftActive = 'list';
    this.periodShiftCommitPending = true;
    commitPeriodShift(this, 'list', delta, target);
  },

  handleDateSelect(this: WorkbenchPageInstance, event: TapEvent): void {
    const businessDate = event.detail?.businessDate;
    if (businessDate === undefined) return;
    selectBusinessDate(this, businessDate);
  },

  handleWeekDaySelect(this: WorkbenchPageInstance, event: TapEvent): void {
    const businessDate = event.currentTarget.dataset.businessDate;
    if (businessDate === undefined) return;
    selectBusinessDate(this, businessDate);
  },

  handleListSelect(this: WorkbenchPageInstance, event: TapEvent): void {
    const businessDate = event.currentTarget.dataset.businessDate;
    if (businessDate === undefined) return;
    selectBusinessDate(this, businessDate);
  },

  handleListCall(this: WorkbenchPageInstance, event: TapEvent): void {
    const phoneNumber = event.currentTarget.dataset.phone;
    if (
      !this.isVisible ||
      this.calendar?.groupId !== this.data.currentGroupId ||
      (this.data.state !== 'ready' && this.data.state !== 'offline') ||
      phoneNumber === undefined ||
      !/^\+?\d[\d ()-]*$/u.test(phoneNumber) ||
      !this.calendar.members.some(
        (member) => member.mobilePhone === phoneNumber || member.shortPhone === phoneNumber,
      )
    )
      return;
    wx.makePhoneCall({
      fail: () => this.setData({ announcement: '未能发起通话。' }),
      phoneNumber,
    });
  },

  handleDetailPhoneToggle(this: WorkbenchPageInstance, event: TapEvent): void {
    const key = event.currentTarget.dataset.key;
    if (key === undefined || key.length === 0) return;
    this.setData({ detailExpansion: toggleDetailExpansion(this.data.detailExpansion, key) });
  },

  handleOpenShiftEvents(this: WorkbenchPageInstance, event: TapEvent): void {
    const assignmentId = event.currentTarget.dataset.assignmentId;
    if (assignmentId === undefined || assignmentId.length === 0) return;
    if (this.data.currentGroupId === '') {
      this.setData({ announcement: '当前群组尚未准备好，请刷新后重试。' });
      return;
    }
    if (!this.data.toolAccess.calendarEvents) {
      this.setData({ announcement: '当前账号无权查看事件记录。' });
      return;
    }
    const assignment = this.calendar?.assignments.find(({ id }) => id === assignmentId);
    if (assignment === undefined) {
      this.setData({ announcement: '当前班次信息尚未准备好，请刷新后重试。' });
      return;
    }
    requestShiftEvents(this, this.data.currentGroupId, assignment);
  },

  handleShiftEventRetry(this: WorkbenchPageInstance): void {
    const assignment = this.shiftEventAssignment;
    if (!this.data.shiftEventSheetOpen || assignment === undefined) return;
    if (!this.data.toolAccess.calendarEvents) {
      this.setData({
        shiftEventErrorMessage: '当前账号无权查看事件记录。',
        shiftEventState: 'error',
      });
      return;
    }
    requestShiftEvents(this, this.data.currentGroupId, assignment);
  },

  handleShiftEventClose(this: WorkbenchPageInstance): void {
    invalidateShiftEventRequest(this);
    this.setData(emptyShiftEventDataPatch());
  },

  handleDirectoryNav(this: WorkbenchPageInstance): void {
    activatePrimaryWorkspace(this, 'directory', {
      filterOpen: false,
      groupOpen: false,
    });
  },

  handleSwapNav(this: WorkbenchPageInstance): void {
    activatePrimaryWorkspace(this, 'swap', { filterOpen: false, groupOpen: false });
  },

  handleProfileNav(this: WorkbenchPageInstance): void {
    activatePrimaryWorkspace(this, 'profile', {
      filterOpen: false,
      groupOpen: false,
      profileAnimating: false,
    });
    this.setData({ profileAnimating: true });
  },

  handleWorkflowCalendarChanged(
    this: WorkbenchPageInstance,
    event: WorkflowCalendarChangedEvent,
  ): void {
    if (
      event.detail.groupId !== undefined &&
      event.detail.groupId !== '' &&
      event.detail.groupId !== this.data.currentGroupId
    ) {
      return;
    }
    this.monthResources.clear();
    void loadWorkbench(this, { forceRefresh: true });
  },

  handleDirectoryPanelReady(this: WorkbenchPageInstance): void {
    recordWorkspaceReady(this, 'directory');
  },

  handleProfilePanelReady(this: WorkbenchPageInstance): void {
    recordWorkspaceReady(this, 'profile');
  },

  handleWorkspaceReady(this: WorkbenchPageInstance, event: WorkspaceChangeEvent): void {
    const workspace = event.currentTarget.dataset.workspace;
    if (isActiveWorkspace(workspace)) recordWorkspaceReady(this, workspace);
  },

  handleWorkspaceRequest(this: WorkbenchPageInstance, event: WorkspaceChangeEvent): void {
    const workspace = event.currentTarget.dataset.workspace;
    if (isActiveWorkspace(workspace)) recordWorkspaceRequest(this, workspace);
  },

  handleMoreNav(this: WorkbenchPageInstance): void {
    activatePrimaryWorkspace(this, 'more', {
      filterOpen: false,
      groupOpen: false,
    });
    void refreshPlatformToolAccess(this);
  },

  handleOpenManualSchedule(this: WorkbenchPageInstance): void {
    navigateGroupTool(this, 'manualSchedule', '/subpackages/scheduling/pages/manual/index');
  },

  handleOpenBackfill(this: WorkbenchPageInstance): void {
    navigateGroupTool(this, 'backfill', '/subpackages/scheduling/pages/backfill/index');
  },

  handleOpenLeave(this: WorkbenchPageInstance): void {
    void navigateWorkflowTool(this, 'leave', '/subpackages/workflows/pages/leave/index');
  },

  handleOpenDuty(this: WorkbenchPageInstance): void {
    void navigateWorkflowTool(this, 'duty', '/subpackages/workflows/pages/duty/index');
  },

  handleOpenSchedulingConfig(this: WorkbenchPageInstance): void {
    navigateGroupTool(
      this,
      'schedulingConfig',
      '/subpackages/organization/pages/scheduling-config/index',
    );
  },

  handleOpenQrVisitor(this: WorkbenchPageInstance): void {
    navigateGroupTool(this, 'qrVisitor', '/subpackages/organization/pages/qr-visitor/index');
  },

  handleOpenPlatformAccounts(this: WorkbenchPageInstance): void {
    navigateGroupTool(
      this,
      'platformAccounts',
      '/subpackages/organization/pages/platform-accounts/index',
    );
  },

  handleOpenExternalDuty(this: WorkbenchPageInstance): void {
    navigateGroupTool(this, 'externalDuty', '/subpackages/insights/pages/external-duty/index');
  },

  handleOpenVisitorAccess(this: WorkbenchPageInstance): void {
    navigateGroupTool(this, 'visitorAccess', '/subpackages/insights/pages/visitor-access/index');
  },

  handleOpenInsights(this: WorkbenchPageInstance): void {
    navigateGroupTool(this, 'insights', '/subpackages/insights/pages/insights/index');
  },

  handleProfileOpenStatistics(this: WorkbenchPageInstance): void {
    navigateGroupTool(this, 'insights', '/subpackages/insights/pages/insights/index');
  },

  handleOpenNotifications(this: WorkbenchPageInstance): void {
    navigateGroupTool(this, 'notifications', '/subpackages/insights/pages/notifications/index');
  },

  handleOpenNotificationSettings(this: WorkbenchPageInstance): void {
    navigateGroupTool(
      this,
      'notificationSettings',
      '/subpackages/insights/pages/notification-settings/index',
    );
  },

  handleOpenExports(this: WorkbenchPageInstance): void {
    navigateGroupTool(this, 'exports', '/subpackages/insights/pages/exports/index');
  },

  handleNotification(this: WorkbenchPageInstance): void {
    if (this.data.currentGroupRoleKind === 'guest') return;
    if (this.data.currentGroupId === '') {
      announceToolNavigationFailure(this, '当前群组尚未准备好，请刷新后重试。');
      return;
    }
    this.setData(
      {
        filterOpen: false,
        filterOpenField: '',
        groupOpen: false,
        notificationAnimating: false,
        notificationSheetOpen: true,
      },
      () => this.setData({ notificationAnimating: true }),
    );
  },

  handleNotificationClose(this: WorkbenchPageInstance): void {
    this.setData({ notificationSheetOpen: false });
  },

  handleNotificationUnreadChanged(
    this: WorkbenchPageInstance,
    event: NotificationUnreadChangedEvent,
  ): void {
    if (!Number.isInteger(event.detail.unreadCount) || event.detail.unreadCount < 0) return;
    // A response started before the user read a notification is now stale.
    this.notificationRequestSerial += 1;
    this.setData({ notificationUnreadCount: event.detail.unreadCount });
  },

  preventSheetTouchMove(): void {},

  handleRetry(this: WorkbenchPageInstance): void {
    void loadWorkbenchWithCapability(this);
  },

  handleOpenIdentity(this: WorkbenchPageInstance): void {
    wx.navigateTo({ url: '/pages/identity/index' });
  },
});

function requestShiftEvents(
  page: WorkbenchPageInstance,
  groupId: string,
  assignment: CalendarDutyAssignment,
): void {
  const requestSerial = page.shiftEventRequestSerial + 1;
  page.shiftEventRequestSerial = requestSerial;
  page.shiftEventAssignment = assignment;
  page.setData({
    shiftEventCards: [],
    shiftEventChangeChain: '',
    shiftEventErrorMessage: '',
    shiftEventMeta: `${assignment.businessDate} ${assignment.shiftTypeName} · ${assignment.scheduleRoleName}`,
    shiftEventSheetOpen: true,
    shiftEventState: 'loading',
  });
  void loadShiftEvents(page, requestSerial, groupId, assignment);
}

async function loadShiftEvents(
  page: WorkbenchPageInstance,
  requestSerial: number,
  groupId: string,
  assignment: CalendarDutyAssignment,
): Promise<void> {
  try {
    const guest = page.data.currentGroupRoleKind === 'guest';
    const generation = getWechatSessionGeneration();
    const role = page.data.currentGroupRoleKind;
    await requireClientCapability(guest ? 'guest' : 'insights');
    const events: ScheduleEvent[] = [];
    let cursor: string | undefined;
    const seen = new Set<string>();
    do {
      const options = { pageSize: 100, ...(cursor === undefined ? {} : { cursor }) };
      const result = guest
        ? await calendarReadClient.getGroupGuestShiftEvents(groupId, assignment.id, options)
        : await insightsReadClient.listEvents(groupId, { ...options, shiftId: assignment.id });
      if (
        !isShiftEventRequestCurrent(page, requestSerial, groupId, assignment.id) ||
        generation !== getWechatSessionGeneration() ||
        role !== page.data.currentGroupRoleKind
      )
        return;
      events.push(...result.events);
      cursor = result.nextCursor;
      if (cursor !== undefined && seen.has(cursor)) throw new Error('Invalid event pagination');
      if (cursor !== undefined) seen.add(cursor);
    } while (cursor !== undefined);
    const result = { events };
    const cards = createShiftEventCards(result.events, assignment);
    page.setData({
      shiftEventCards: cards,
      shiftEventChangeChain: getShiftEventChangeChain(result.events, assignment.id) ?? '',
      shiftEventErrorMessage: '',
      shiftEventState: cards.length === 0 ? 'empty' : 'ready',
    });
  } catch (error) {
    if (!isShiftEventRequestCurrent(page, requestSerial, groupId, assignment.id)) return;
    if (
      page.data.currentGroupRoleKind === 'guest' &&
      (error instanceof ClientCapabilityDisabledError ||
        [401, 403, 404, 410].includes(getErrorStatus(error) ?? 0))
    ) {
      page.requestSerial++;
      resetCalendarContext(page);
      page.setData({ state: 'error', errorMessage: '访客权限或班次已不可用，请重新加载。' });
      return;
    }
    page.setData({
      shiftEventCards: [],
      shiftEventChangeChain: '',
      shiftEventErrorMessage: getShiftEventErrorMessage(error),
      shiftEventState: 'error',
    });
  }
}

function invalidateShiftEventRequest(page: WorkbenchPageInstance): void {
  page.shiftEventRequestSerial += 1;
  page.shiftEventAssignment = undefined;
}

function isShiftEventRequestCurrent(
  page: WorkbenchPageInstance,
  requestSerial: number,
  groupId: string,
  assignmentId: string,
): boolean {
  return (
    page.isVisible &&
    page.data.shiftEventSheetOpen &&
    requestSerial === page.shiftEventRequestSerial &&
    groupId === page.data.currentGroupId &&
    page.shiftEventAssignment?.id === assignmentId
  );
}

function emptyShiftEventDataPatch(): Pick<
  WorkbenchPageData,
  | 'shiftEventCards'
  | 'shiftEventChangeChain'
  | 'shiftEventErrorMessage'
  | 'shiftEventMeta'
  | 'shiftEventSheetOpen'
  | 'shiftEventState'
> {
  return {
    shiftEventCards: [],
    shiftEventChangeChain: '',
    shiftEventErrorMessage: '',
    shiftEventMeta: '',
    shiftEventSheetOpen: false,
    shiftEventState: 'closed',
  };
}

function getShiftEventErrorMessage(error: unknown): string {
  if (error instanceof ClientCapabilityDisabledError) {
    return '事件记录暂时不可用，请稍后重试。';
  }
  if (getErrorStatus(error) === 401) return '登录状态已失效，请重新登录。';
  if (getErrorStatus(error) === 403) return '当前账号无权查看事件记录。';
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { readonly code?: string }).code === 'NETWORK_ERROR'
  ) {
    return '网络连接失败，请稍后重试。';
  }
  return '事件记录暂时无法加载，请稍后重试。';
}

function startNotificationPolling(page: WorkbenchPageInstance): void {
  stopNotificationPolling(page);
  void refreshNotificationUnreadCount(page);
  scheduleNotificationPoll(page);
}

function stopCalendarStream(page: WorkbenchPageInstance): void {
  page._calendarStreamStop?.();
  page._calendarStreamStop = undefined;
  page._calendarStreamKey = undefined;
  page._calendarSyncTask = undefined;
  page._calendarSyncPending = false;
}

function startCalendarStream(page: WorkbenchPageInstance): void {
  const groupId = page.data.currentGroupId;
  const ownerId = getStoredWechatProfile()?.id;
  if (
    !page.isVisible ||
    (page.data.state !== 'ready' && page.data.state !== 'offline') ||
    ownerId === undefined ||
    groupId === '' ||
    page.data.currentGroupRoleKind === 'guest'
  )
    return;
  const key = `${ownerId}:${groupId}`;
  if (page._calendarStreamKey === key) return;
  stopCalendarStream(page);
  page._calendarStreamKey = key;
  const sync = () => {
    if (!page.isVisible || page._calendarStreamKey !== key) return;
    page._calendarSyncPending = true;
    if (page._calendarSyncTask !== undefined) return;
    const task = {};
    page._calendarSyncTask = task;
    page._calendarSyncPending = false;
    void refreshWorkbenchWindow(page, { validate: true }).finally(() => {
      if (page._calendarSyncTask !== task) return;
      page._calendarSyncTask = undefined;
      if (page._calendarSyncPending) sync();
    });
  };
  page._calendarStreamStop = subscribeCalendarChanges(groupId, sync, () => {
    if (page._calendarStreamKey !== key) return;
    clearWorkbenchGroupCaches(ownerId, groupId);
    stopCalendarStream(page);
    // Use the existing authenticated reload path for expiry/revocation recovery.
    void loadWorkbenchWithCapability(page, { forceRefresh: true });
  });
}

function scheduleNotificationPoll(page: WorkbenchPageInstance): void {
  if (!page.isVisible || page.data.currentGroupRoleKind === 'guest') return;
  const generation = page._notificationPollGeneration;
  page._notificationPollTimer = setTimeout(() => {
    if (generation !== page._notificationPollGeneration) return;
    page._notificationPollTimer = undefined;
    void refreshNotificationUnreadCount(page).finally(() => {
      if (generation === page._notificationPollGeneration) scheduleNotificationPoll(page);
    });
  }, NOTIFICATION_POLL_INTERVAL_MS);
}

function stopNotificationPolling(page: WorkbenchPageInstance): void {
  // A poll may still be waiting for the network after its timer fired.
  page._notificationPollGeneration += 1;
  if (page._notificationPollTimer === undefined) return;
  clearTimeout(page._notificationPollTimer);
  page._notificationPollTimer = undefined;
}

async function refreshNotificationUnreadCount(
  page: WorkbenchPageInstance,
  groupId = page.data.currentGroupId,
): Promise<void> {
  const requestSerial = page.notificationRequestSerial + 1;
  page.notificationRequestSerial = requestSerial;
  if (groupId === '' || page.data.currentGroupRoleKind === 'guest') {
    if (page.data.notificationUnreadCount !== 0) page.setData({ notificationUnreadCount: 0 });
    return;
  }
  try {
    await requireClientCapability('insights');
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    const result = await notificationClient.unreadCount(groupId);
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    page.setData({ notificationUnreadCount: result.unreadCount });
  } catch (error) {
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    if (error instanceof ClientCapabilityDisabledError) {
      page.setData({ notificationUnreadCount: 0 });
    }
    // Transient network failures keep the last known count until the next poll.
  }
}

function isNotificationRequestCurrent(
  page: WorkbenchPageInstance,
  requestSerial: number,
  groupId: string,
): boolean {
  return (
    page.isVisible &&
    requestSerial === page.notificationRequestSerial &&
    groupId === page.data.currentGroupId &&
    page.data.currentGroupRoleKind !== 'guest'
  );
}

async function loadWorkbench(
  page: WorkbenchPageInstance,
  options: { readonly forceRefresh?: boolean } = {},
): Promise<void> {
  recordWorkspaceRequest(page, 'calendar');
  const requestSerial = page.requestSerial + 1;
  page.requestSerial = requestSerial;
  page._openingWindowSerial = requestSerial;
  try {
    await awaitWechatSessionRecovery();
    if (!page.isVisible || page.requestSerial !== requestSerial) return;
  } catch (error) {
    if (page.isVisible && page.requestSerial === requestSerial) {
      page._openingWindowSerial = undefined;
      page.setData({
        canReLogin: false,
        state: 'error',
        errorMessage: getIdentityErrorMessage(error),
      });
    }
    return;
  }
  const ownerId = getStoredWechatProfile()?.id;
  if (page.requestOwnerId !== ownerId) clearWorkbenchAccess(page);
  page.requestOwnerId = ownerId;
  const hasLoadedData = page.calendar !== undefined && page.holidays !== undefined;
  page.setData({
    canReLogin: false,
    errorMessage: '',
    state: hasLoadedData ? page.data.state : 'loading',
  });
  try {
    if (ownerId === undefined) {
      throw { code: 'AUTH_REQUIRED', status: 401 };
    }
    let groups: readonly GroupSummary[];
    let groupSnapshotOffline = false;
    const preview = !hasLoadedData ? previewStoredCalendar(page, ownerId) : undefined;
    try {
      groups = await client.listGroups(() => isCurrentRequest(page, requestSerial));
    } catch (error) {
      if (
        isCurrentRequest(page, requestSerial) &&
        [401, 403].includes(getErrorStatus(error) ?? 0)
      ) {
        const stored = readStoredWorkbenchGroupId(ownerId);
        if (stored) clearWorkbenchGroupCaches(ownerId, stored);
      }
      if (!canUseWorkbenchOfflineFallback(error)) throw error;
      const cachedGroups = readWorkbenchGroupSnapshot(ownerId);
      if (cachedGroups === undefined) throw error;
      groups = cachedGroups;
      groupSnapshotOffline = true;
    }
    if (!isCurrentRequest(page, requestSerial)) return;
    if (groups.length === 0) {
      resetCalendarContext(page, true);
      page.notificationRequestSerial += 1;
      invalidateShiftEventRequest(page);
      page.setData({
        canManageScheduleTools: false,
        canOpenGroupSettings: false,
        currentGroupId: '',
        currentGroupIsDeveloperAdmin: false,
        currentGroupName: '暂无可查看的群组',
        currentGroupRole: '',
        currentGroupRoleKind: 'member',
        currentGroupVersion: 0,
        directoryPermissionContextReady: false,
        groups,
        notificationSheetOpen: false,
        notificationUnreadCount: 0,
        ...emptyShiftEventDataPatch(),
        state: 'empty',
        workflowPanelsMounted: false,
        toolAccess: createWorkbenchToolAccess(undefined, getClientCapabilitySnapshot()),
      });
      return;
    }
    const storedGroupId = readStoredWorkbenchGroupId(ownerId);
    const selectedGroup = groups.find((group) => group.id === storedGroupId) ?? groups[0];
    if (selectedGroup === undefined) return;
    const groupChanged =
      page.data.currentGroupId !== selectedGroup.id ||
      page.data.currentGroupRoleKind !== selectedGroup.role;
    if (selectedGroup.role === 'guest') clearWorkbenchCalendarCache(ownerId, selectedGroup.id);
    const toolAccess = createWorkbenchToolAccess(
      selectedGroup,
      getClientCapabilitySnapshot(),
      hasPlatformToolAccess(page),
    );
    if (groupChanged) {
      if (
        preview?.id !== selectedGroup.id ||
        preview.role !== selectedGroup.role ||
        preview.version !== selectedGroup.version
      ) {
        resetCalendarContext(page, true);
      }
      page.notificationRequestSerial += 1;
      invalidateShiftEventRequest(page);
      page.setData({
        currentGroupId: selectedGroup.id,
        currentGroupIsDeveloperAdmin: selectedGroup.isDeveloperAdmin === true,
        currentGroupName: selectedGroup.name,
        currentGroupRole: formatRole(selectedGroup),
        currentGroupRoleKind: selectedGroup.role,
        currentGroupVersion: selectedGroup.version,
        notificationSheetOpen: false,
        notificationUnreadCount: 0,
        ...emptyShiftEventDataPatch(),
      });
      if (preview?.id !== selectedGroup.id || selectedGroup.role === 'guest')
        writeStoredWorkbenchGroupId(ownerId, selectedGroup.id);
    }
    page.setData({
      canManageScheduleTools: toolAccess.manualSchedule,
      canOpenGroupSettings: toolAccess.groupSettings,
      currentGroupIsDeveloperAdmin: selectedGroup.isDeveloperAdmin === true,
      currentGroupName: selectedGroup.name,
      currentGroupRole: formatRole(selectedGroup),
      currentGroupRoleKind: selectedGroup.role,
      currentGroupVersion: selectedGroup.version,
      directoryContextRevision:
        page.data.directoryContextRevision + (groupSnapshotOffline || groupChanged ? 0 : 1),
      directoryPermissionContextReady: !groupSnapshotOffline,
      groups,
      toolAccess,
      ...(selectedGroup.role === 'guest'
        ? {
            activeWorkspace: 'calendar' as const,
            activeWorkspaceIndex: 0,
            workspacePreloadQueue: [],
          }
        : {}),
      workflowPanelsMounted: toolAccess.leave,
    });
    if (
      !groupSnapshotOffline &&
      page.data.activeWorkspace === 'more' &&
      selectedGroup.role !== 'guest' &&
      selectedGroup.isDeveloperAdmin !== true &&
      (page.platformAccessCheck?.ownerId !== ownerId ||
        page.platformAccessCheck.generation !== getWechatSessionGeneration())
    )
      void refreshPlatformToolAccess(page);
    if (selectedGroup.role === 'guest') stopNotificationPolling(page);
    if (!groupSnapshotOffline) void loadCalendarPreferences(page, selectedGroup.id);

    if (selectedGroup.role === 'guest' && groupSnapshotOffline) throw { code: 'NETWORK_ERROR' };

    const requestedMonths = getRequestedMonths(
      page.data.viewMode,
      page.data.businessMonth,
      page.data.weekStart,
    );
    page._openingWindowSerial = requestSerial;
    const plan =
      selectedGroup.role === 'guest'
        ? UNAVAILABLE_CALENDAR_WINDOW_PLAN
        : await planCalendarWindow(
            page,
            ownerId,
            selectedGroup.id,
            requestedMonths,
            requestSerial,
            applyCachedMonthWindow(page, ownerId, selectedGroup.id, requestedMonths),
          );
    if (!isCurrentRequest(page, requestSerial)) return;
    const monthReadOptions = (businessMonth: string) => ({
      forceRefresh: options.forceRefresh === true && !plan.freshMonths.has(businessMonth),
      preferCache: plan.freshMonths.has(businessMonth),
    });
    const readHolidays = createHolidayReader(page, requestedMonths, {
      forceRefresh: options.forceRefresh === true && !plan.available,
      versions: plan.holidayVersions,
    });
    const activeMonth = getActiveBusinessMonth(page);
    const staged = loadActiveThenAdjacent(requestedMonths, activeMonth, (businessMonth) =>
      readMonth(page, ownerId, selectedGroup.id, businessMonth, requestSerial, readHolidays, {
        ...monthReadOptions(businessMonth),
      }),
    );
    const active = await staged.active;
    if (!isCurrentRequest(page, requestSerial)) return;
    const activeResult = groupSnapshotOffline
      ? active
      : confirmVisibleMonth(ownerId, selectedGroup.id, active, plan);
    if (!applyMonthWindow(page, [activeResult], requestedMonths)) {
      throw new Error('Calendar month data is unavailable.');
    }
    const commitCursor = (results: readonly MonthReadResult[]) => {
      const successful = new Set(
        results.filter((result) => !result.offline).map((result) => result.calendar.businessMonth),
      );
      if (
        plan.cursor !== undefined &&
        requestedMonths.every((month) => plan.freshMonths.has(month) || successful.has(month))
      ) {
        writeWorkbenchCalendarCursor(ownerId, selectedGroup.id, plan.cursor);
      }
    };
    // The cursor may only advance once every month it covers has been read. A
    // still-pending or failed background read must leave it where it was so the
    // next validation asks for the same months again.
    commitCursor([activeResult]);
    ensureMonthContacts(page);
    const filterMemberOptions = createFilterOptions(
      page.calendar.members.map((member) => ({
        label: member.realName,
        value: member.membershipId,
      })),
      page.data.filterMembershipIds,
    );
    const filterRoleOptions = createFilterOptions(page.calendar.roles, page.data.filterRoleIds);
    const filterShiftTypeOptions = createFilterOptions(
      page.calendar.shiftTypes.map((shiftType) => ({
        label: `${shiftType.name}（${shiftType.abbreviation}）`,
        value: shiftType.id,
      })),
      page.data.filterShiftTypeIds,
    );
    const firstPaint = new Promise<void>((resolve) =>
      setCalendarData(
        page,
        createChangedViewPatch(page, {
          ...createViewPatch(page),
          canReLogin: false,
          filterMemberOptions,
          filterMemberSummary: getFilterSummary(
            filterMemberOptions,
            page.data.filterMembershipIds,
            '全部成员',
          ),
          filterRoleOptions,
          filterRoleSummary: getFilterSummary(
            filterRoleOptions,
            page.data.filterRoleIds,
            '全部岗位',
          ),
          filterShiftTypeOptions,
          filterShiftTypeSummary: getFilterSummary(
            filterShiftTypeOptions,
            page.data.filterShiftTypeIds,
            '全部班种',
          ),
          offlineNotice:
            groupSnapshotOffline || activeResult.offline
              ? '离线只读 · 显示最近一次成功读取的排班'
              : '',
          state: groupSnapshotOffline || activeResult.offline ? 'offline' : 'ready',
        }),
        () => {
          resolve();
          if (!isCurrentRequest(page, requestSerial)) return;
          page._openingWindowSerial = undefined;
          completeCoreReadyProbe(page);
          flushPendingScrollTarget(page);
          if (groupChanged && page.isVisible) {
            startNotificationPolling(page);
          }
        },
      ),
    );
    void Promise.all([firstPaint, staged.adjacent])
      .then(([, adjacentResults]) => {
        if (!isCurrentRequest(page, requestSerial) || adjacentResults.length === 0) return;
        if (!applyMonthWindow(page, adjacentResults, requestedMonths)) return;
        commitCursor([activeResult, ...adjacentResults]);
        const patch = createChangedViewPatch(page, createViewPatch(page));
        if (Object.keys(patch).length > 0) setCalendarData(page, patch);
      })
      .catch((error: unknown) => failClosedAfterBackgroundRead(page, requestSerial, error))
      .finally(() => {
        reconcileWorkbenchOwner(page, requestSerial);
        if (!isCurrentRequest(page, requestSerial)) return;
        if (page.data.state !== 'ready' && page.data.state !== 'offline') return;
        startCalendarStream(page);
        const visible = getRequestedMonths(
          page.data.viewMode,
          page.data.businessMonth,
          page.data.weekStart,
        );
        if (visible.some((month) => !requestedMonths.includes(month)))
          void refreshWorkbenchWindow(page);
      });
  } catch (error) {
    if (!isCurrentRequest(page, requestSerial)) return;
    if ([401, 403].includes(getErrorStatus(error) ?? 0)) clearWorkbenchAccess(page);
    else resetCalendarContext(page);
    const message = getReadErrorMessage(error);
    page.setData({
      canReLogin: isAuthRequired(error),
      errorMessage: message,
      state: 'error',
    });
  } finally {
    reconcileWorkbenchOwner(page, requestSerial);
  }
}

function reconcileWorkbenchOwner(page: WorkbenchPageInstance, requestSerial: number): void {
  if (!page.isVisible || page.requestSerial !== requestSerial) return;
  const ownerId = getStoredWechatProfile()?.id;
  if (page.requestOwnerId === ownerId) return;
  page.requestSerial += 1;
  clearWorkbenchAccess(page);
  if (ownerId === undefined) {
    page.setData({
      state: 'error',
      canReLogin: true,
      errorMessage: '登录状态已失效，请重新登录。',
    });
  } else {
    void loadWorkbenchWithCapability(page);
  }
}

function checkReminderAfterLoad(page: WorkbenchPageInstance): void {
  if (!page._reminderPending || !page.isVisible || !page.data.accountSecurityReady) return;
  if (
    !page.data.workspaceReady.calendar &&
    page.data.state !== 'empty' &&
    page.data.state !== 'error'
  )
    return;
  page._reminderPending = false;
  void accountSecurity.checkReminder.call(page);
}

function completeCoreReadyProbe(page: WorkbenchPageInstance): void {
  startPrimaryWorkspacePreload(page);
  checkReminderAfterLoad(page);
  const coreMeasurement = page._performanceProbe?.complete('core-ready');
  const foregroundMeasurement = page._performanceProbe?.complete('foreground-ready');
  const measurement = coreMeasurement ?? foregroundMeasurement;
  if (measurement === undefined) return;
  recordMiniTelemetryPerformance('workbench', measurement.metric, measurement.durationMs);
  if (!page._performanceDiagnosticsEnabled) return;
  page.setData({
    performanceEvidence: formatNativePerformanceEvidence(measurement, {
      label: coreMeasurement === undefined ? '前台恢复' : '工作台可交互',
      requiredSamples: 5,
      thresholdMs: 2500,
    }),
  });
}

async function loadWorkbenchWithCapability(
  page: WorkbenchPageInstance,
  options: { readonly forceRefresh?: boolean } = {},
): Promise<void> {
  const intentSerial = page.requestSerial;
  page._openingWindowSerial = intentSerial;
  try {
    await requireClientCapability('core');
    if (!page.isVisible || page.requestSerial !== intentSerial) return;
    syncWorkbenchToolAccess(page);
    await loadWorkbench(page, options);
  } catch (error) {
    if (page.isVisible && page.requestSerial === intentSerial)
      setWorkbenchCapabilityError(page, error);
  } finally {
    checkReminderAfterLoad(page);
  }
}

function setWorkbenchCapabilityError(page: WorkbenchPageInstance, error: unknown): void {
  if (!(error instanceof ClientCapabilityDisabledError)) return;
  resetCalendarContext(page);
  page.notificationRequestSerial += 1;
  page.requestSerial += 1;
  invalidateShiftEventRequest(page);
  page.setData({
    canReLogin: false,
    errorMessage: error.message,
    notificationSheetOpen: false,
    notificationUnreadCount: 0,
    ...emptyShiftEventDataPatch(),
    offlineNotice: '',
    state: 'error',
    workflowsEnabled: false,
    toolAccess: createWorkbenchToolAccess(undefined, getClientCapabilitySnapshot()),
    workflowPanelsMounted: false,
  });
}

function hasPlatformToolAccess(page: WorkbenchPageInstance): boolean {
  const access = page.platformAccessCheck;
  return (
    access?.allowed === true &&
    access.ownerId === getStoredWechatProfile()?.id &&
    access.generation === getWechatSessionGeneration()
  );
}

async function refreshPlatformToolAccess(page: WorkbenchPageInstance): Promise<void> {
  page.platformAccessCheck = undefined;
  syncWorkbenchToolAccess(page);
  const ownerId = getStoredWechatProfile()?.id;
  const group = page.data.groups.find((candidate) => candidate.id === page.data.currentGroupId);
  if (
    ownerId === undefined ||
    group === undefined ||
    group.role === 'guest' ||
    group.isDeveloperAdmin === true
  )
    return;

  const check = { ownerId, generation: getWechatSessionGeneration(), allowed: false };
  page.platformAccessCheck = check;
  try {
    const status = await readRuntimePlatformMe(
      getStoredWechatToken,
      getWechatRequestAuthentication(),
    );
    if (
      !page.isVisible ||
      page.data.activeWorkspace !== 'more' ||
      page.platformAccessCheck !== check ||
      getStoredWechatProfile()?.id !== ownerId ||
      getWechatSessionGeneration() !== check.generation
    )
      return;
    if (status.isPlatformAdmin) {
      check.allowed = true;
      syncWorkbenchToolAccess(page);
    }
  } catch {
    // An unavailable platform status cannot grant a member extra tools.
  }
}

function syncWorkbenchToolAccess(page: WorkbenchPageInstance): WorkbenchToolAccess {
  const capability = getClientCapabilitySnapshot();
  const workflowsEnabled = capability.global && capability.workflows;
  const currentGroup = page.data.groups.find(
    (candidate) => candidate.id === page.data.currentGroupId,
  );
  const toolAccess = createWorkbenchToolAccess(
    currentGroup,
    capability,
    hasPlatformToolAccess(page),
  );
  if (!toolAccess.calendarEvents && page.data.shiftEventSheetOpen) {
    invalidateShiftEventRequest(page);
    page.setData(emptyShiftEventDataPatch());
  }
  page.setData({
    canManageScheduleTools: toolAccess.manualSchedule,
    canOpenGroupSettings: toolAccess.groupSettings,
    toolAccess,
    workflowPanelsMounted: toolAccess.leave,
    workflowsEnabled,
  });
  return toolAccess;
}

function activatePrimaryWorkspace(
  page: WorkbenchPageInstance,
  workspace: ActiveWorkspace,
  patch: Partial<WorkbenchPageData> = {},
): void {
  if (workspace !== page.data.activeWorkspace) {
    page.setData({ shiftCardExpansion: reconcileShiftCardExpansion(undefined, [], []) });
    stopDutyRefresh(page);
    stopDeferredListRendering(page);
  }
  const index = PRIMARY_WORKSPACES.indexOf(workspace);
  const workspaceMounted = page.data.workspaceMounted[workspace]
    ? page.data.workspaceMounted
    : { ...page.data.workspaceMounted, [workspace]: true };
  page.setData({
    ...patch,
    activeWorkspace: workspace,
    activeWorkspaceIndex: index,
    workspaceMounted,
    workspacePreloadQueue: page.data.workspacePreloadQueue.filter(
      (candidate) => candidate !== workspace,
    ),
  });
  if (workspace === 'calendar') refreshView(page);
}

function startPrimaryWorkspacePreload(page: WorkbenchPageInstance): void {
  if (page.data.workspacePreloadQueue.length > 0) return;
  const workspacePreloadQueue = (['directory', 'profile', 'swap'] as const).filter(
    (workspace) => !page.data.workspaceReady[workspace] && canPreloadWorkspace(page, workspace),
  );
  page.setData(
    {
      workspacePreloadQueue,
      workspaceReady: { ...page.data.workspaceReady, calendar: true },
    },
    () => mountNextWorkspace(page),
  );
}

function canPreloadWorkspace(page: WorkbenchPageInstance, workspace: ActiveWorkspace): boolean {
  if (workspace === 'directory') return page.data.canOpenGroupSettings;
  if (workspace === 'swap') return page.data.toolAccess.leave;
  return true;
}

function mountNextWorkspace(page: WorkbenchPageInstance): void {
  const workspace = page.data.workspacePreloadQueue[0];
  if (workspace === undefined) return;
  if (!canPreloadWorkspace(page, workspace) || page.data.workspaceReady[workspace]) {
    page.setData({ workspacePreloadQueue: page.data.workspacePreloadQueue.slice(1) }, () =>
      mountNextWorkspace(page),
    );
    return;
  }
  if (!page.data.workspaceMounted[workspace]) {
    page.setData({
      workspaceMounted: { ...page.data.workspaceMounted, [workspace]: true },
    });
  }
}

function markWorkspaceReady(page: WorkbenchPageInstance, workspace: ActiveWorkspace): void {
  if (page.data.workspaceReady[workspace]) return;
  page.setData(
    {
      ...(workspace === 'directory' ? { directoryPanelReady: true } : {}),
      ...(workspace === 'profile' ? { profilePanelReady: true } : {}),
      workspacePreloadQueue: page.data.workspacePreloadQueue.filter(
        (candidate) => candidate !== workspace,
      ),
      workspaceReady: { ...page.data.workspaceReady, [workspace]: true },
    },
    () => mountNextWorkspace(page),
  );
}

function recordWorkspaceReady(page: WorkbenchPageInstance, workspace: ActiveWorkspace): void {
  page.setData(
    {
      workspaceAttachedCounts: {
        ...page.data.workspaceAttachedCounts,
        [workspace]: page.data.workspaceAttachedCounts[workspace] + 1,
      },
      workspaceReadyEventCounts: {
        ...page.data.workspaceReadyEventCounts,
        [workspace]: page.data.workspaceReadyEventCounts[workspace] + 1,
      },
    },
    () => markWorkspaceReady(page, workspace),
  );
}

function recordWorkspaceRequest(page: WorkbenchPageInstance, workspace: ActiveWorkspace): void {
  page.setData({
    workspaceRequestCounts: {
      ...page.data.workspaceRequestCounts,
      [workspace]: page.data.workspaceRequestCounts[workspace] + 1,
    },
  });
}

function isActiveWorkspace(value: string | undefined): value is ActiveWorkspace {
  return PRIMARY_WORKSPACES.includes(value as ActiveWorkspace);
}

async function navigateWorkflowTool(
  page: WorkbenchPageInstance,
  toolId: 'duty' | 'leave',
  route: string,
): Promise<void> {
  try {
    await requireClientCapability('workflows');
    syncWorkbenchToolAccess(page);
    if (!page.data.toolAccess[toolId]) {
      announceToolNavigationFailure(page, '当前群组不能使用工作流功能。');
      return;
    }
    navigateGroupTool(page, toolId, route);
  } catch (error) {
    syncWorkbenchToolAccess(page);
    announceToolNavigationFailure(
      page,
      error instanceof ClientCapabilityDisabledError
        ? error.message
        : '工作流页面暂时无法打开，请稍后重试。',
    );
  }
}

function navigateGroupTool(
  page: WorkbenchPageInstance,
  toolId: WorkbenchToolId,
  route: string,
): void {
  if (page.data.currentGroupId === '') {
    announceToolNavigationFailure(page, '当前群组尚未准备好，请刷新后重试。');
    return;
  }
  const toolAccess = syncWorkbenchToolAccess(page);
  if (!toolAccess[toolId]) {
    announceToolNavigationFailure(page, '当前账号无权访问此工具。');
    return;
  }
  const groupId = encodeURIComponent(page.data.currentGroupId);
  if (toolId === 'exports') recordExportRenderStage('open-requested');
  wx.navigateTo({
    fail: () => announceToolNavigationFailure(page, '页面暂时无法打开，请稍后重试。'),
    url: `${route}?groupId=${groupId}`,
  });
}

function announceToolNavigationFailure(page: WorkbenchPageInstance, message: string): void {
  page.setData({ announcement: message });
  const showToast = (
    wx as unknown as {
      readonly showToast?: (options: { readonly icon: 'none'; readonly title: string }) => void;
    }
  ).showToast;
  showToast?.({ icon: 'none', title: message });
}

interface CalendarWindowPlan {
  /** Cached months the server still considers current. */
  readonly freshMonths: ReadonlySet<string>;
  /** Holiday year → server version, so a republished calendar busts the cache. */
  readonly holidayVersions: ReadonlyMap<number, number>;
  /** Set when the incremental endpoint answered; false falls back to today's reads. */
  readonly available: boolean;
  readonly cursor: { readonly lastSeq: number; readonly revision: number } | undefined;
}

const UNAVAILABLE_CALENDAR_WINDOW_PLAN: CalendarWindowPlan = {
  available: false,
  cursor: undefined,
  freshMonths: new Set<string>(),
  holidayVersions: new Map<number, number>(),
};

// A preview never grants permissions. A group switch must also match the
// identity and permissions already selected in the live workbench.
function previewStoredCalendar(
  page: WorkbenchPageInstance,
  ownerId: string,
): GroupSummary | undefined {
  const groupId = readStoredWorkbenchGroupId(ownerId);
  if (!groupId) return undefined;
  const group = readWorkbenchGroupSnapshot(ownerId)?.find((entry) => entry.id === groupId);
  if (!group) return undefined;
  if (
    page.data.currentGroupId !== '' &&
    (page.data.currentGroupId !== group.id ||
      page.data.currentGroupRoleKind !== group.role ||
      page.data.currentGroupVersion !== group.version)
  )
    return undefined;
  const display = readWorkbenchDisplay(ownerId, group);
  if (!display) return undefined;
  const view = page._calendarViewInitialized ? page.data.viewMode : display.view;
  const months =
    view === 'week' ? getWeekBusinessMonths(page.data.weekStart) : [page.data.businessMonth];
  const now = Date.now();
  const visible: MonthReadResult[] = [];
  for (const month of months) {
    const entry = readWorkbenchCache(ownerId, groupId, month, now, { ignoreAge: true });
    if (!entry || now - entry.savedAt >= WORKBENCH_CACHE_TTL_MS) return undefined;
    visible.push({ ...entry, context: calendarContext(page), offline: false, prerendered: true });
  }
  if (!applyMonthWindow(page, visible, months)) return undefined;
  page._groupMonthShiftTypeId = display.monthShiftTypeId;
  setCalendarData(page, {
    ...createViewPatch(page, page.data, false, view, group.name),
    viewMode: view,
    state: 'ready',
    offlineNotice: '正在核对最新排班',
  });
  return group;
}

function confirmVisibleMonth(
  ownerId: string,
  groupId: string,
  result: MonthReadResult,
  plan: CalendarWindowPlan,
): MonthReadResult {
  const month = result.calendar.businessMonth;
  if (result.offline || result.savedAt === undefined || !plan.freshMonths.has(month)) return result;
  const verifiedAt = Date.now();
  confirmWorkbenchMonth(ownerId, groupId, month, result.savedAt, verifiedAt);
  return { ...result, savedAt: verifiedAt };
}

function applyCachedMonthWindow(
  page: WorkbenchPageInstance,
  ownerId: string,
  groupId: string,
  requestedMonths: readonly string[],
  navigation = false,
): ReadonlySet<string> | undefined {
  const available = new Set<string>();
  if (page.data.currentGroupRoleKind === 'guest' || groupId === '') return undefined;
  const context = calendarContext(page);
  const cached: MonthReadResult[] = [];
  const now = Date.now();
  let foundPersisted = false;
  for (const businessMonth of requestedMonths) {
    if (navigation) {
      const existing = page.monthResources.get(businessMonth) ?? page.monthCache.get(businessMonth);
      if (existing?.context === context && !existing.offline && !existing.prerendered) {
        available.add(businessMonth);
        continue;
      }
    }
    const entry = readWorkbenchCache(ownerId, groupId, businessMonth, now, {
      ignoreAge: true,
    });
    if (entry !== undefined) {
      foundPersisted = true;
      available.add(businessMonth);
      if (now - entry.savedAt >= WORKBENCH_CACHE_TTL_MS) continue;
      cached.push({
        ...entry,
        context,
        offline: false,
        prerendered: true,
      });
    }
  }
  // Ordinary swipes within the live window need no extra round trip.
  if (navigation && !foundPersisted) return undefined;
  const activeMonth = getActiveBusinessMonth(page);
  if (
    cached.some((item) => item.calendar.businessMonth === activeMonth) &&
    applyMonthWindow(page, cached, requestedMonths)
  ) {
    applyChangedViewPatch(page, {
      ...createViewPatch(page),
      ...(navigation ? { offlineNotice: '正在核对最新排班' } : {}),
      state: 'ready',
    });
  }
  return available;
}

/**
 * Asks the server ledger which cached months are still current.
 *
 * The endpoint is optional by contract: any failure (404 from an older API
 * deployment or offline) returns the unavailable plan and every
 * caller falls back to the previous TTL/window behaviour.
 */
async function planCalendarWindow(
  page: WorkbenchPageInstance,
  ownerId: string,
  groupId: string,
  requestedMonths: readonly string[],
  requestSerial: number,
  loadedMonths?: ReadonlySet<string>,
): Promise<CalendarWindowPlan> {
  const stored = readWorkbenchCalendarCursor(ownerId, groupId);
  const cachedMonths =
    loadedMonths ??
    new Set(
      requestedMonths.filter(
        (businessMonth) =>
          readWorkbenchCache(ownerId, groupId, businessMonth, Date.now(), { ignoreAge: true }) !==
          undefined,
      ),
    );
  // A completely cold window has nothing to validate. Read its authoritative
  // payloads immediately; leave the cursor untouched so the next warm read
  // still validates every intervening change. Keep annual holiday validation
  // when that shared cache survives independently of the month snapshots.
  if (
    cachedMonths.size === 0 &&
    page.monthResources.size === 0 &&
    page.monthCache.size === 0 &&
    requestedMonths.every(
      (month) =>
        readPersistentHolidayVersion(Number(month.slice(0, 4))) === undefined &&
        readPersistentHolidays(Number(month.slice(0, 4))) === undefined,
    )
  )
    return UNAVAILABLE_CALENDAR_WINDOW_PLAN;
  let changes: CalendarChangesReadModel;
  try {
    changes = await client.getCalendarChanges(groupId, stored?.lastSeq ?? 0);
  } catch (error) {
    if (isCurrentRequest(page, requestSerial) && [401, 403].includes(getErrorStatus(error) ?? 0)) {
      clearWorkbenchGroupCaches(ownerId, groupId);
      throw error;
    }
    return UNAVAILABLE_CALENDAR_WINDOW_PLAN;
  }
  if (!isCurrentRequest(page, requestSerial)) return UNAVAILABLE_CALENDAR_WINDOW_PLAN;

  const stale = new Set<string>();
  const affectsEveryMonth =
    changes.resync || changes.changes.some((change) => change.businessMonth === undefined);
  if (affectsEveryMonth) {
    clearWorkbenchCalendarCache(ownerId, groupId);
    page.monthCache.clear();
    page.monthResources.clear();
    page.contactsRefreshRequested.clear();
    for (const businessMonth of requestedMonths) stale.add(businessMonth);
  } else {
    for (const change of changes.changes) {
      const businessMonth = change.businessMonth;
      if (businessMonth !== undefined) stale.add(businessMonth);
    }
    invalidateWorkbenchMonths(ownerId, groupId, stale);
    for (const month of stale) {
      page.monthCache.delete(month);
      page.monthResources.delete(month);
    }
  }
  // Holidays are published per year and are not part of the group ledger, so a
  // confirmed revision would otherwise never reach a month that is already
  // cached. This only widens the window when the device can prove the year it
  // holds is out of date; a device with no stored version is corrected by the
  // version-aware read of whichever month it actually displays.
  const holidayVersions = new Map(
    changes.holidayVersions.map((entry) => [entry.year, entry.version]),
  );
  for (const businessMonth of requestedMonths) {
    const year = Number(businessMonth.slice(0, 4));
    const published = holidayVersions.get(year);
    const storedVersion = readPersistentHolidayVersion(year);
    if (published !== undefined && storedVersion !== undefined && storedVersion !== published) {
      page.holidayReads.delete(year);
    }
  }

  const freshMonths = new Set([...cachedMonths].filter((month) => !stale.has(month)));
  return {
    available: true,
    cursor: { lastSeq: changes.revision, revision: changes.revision },
    freshMonths,
    holidayVersions,
  };
}

/**
 * Upgrades legacy caches that predate the owner/group contact snapshot.
 * A new snapshot hydrates other cached months without further network reads.
 */
function ensureMonthContacts(page: WorkbenchPageInstance): void {
  const groupId = page.data.currentGroupId;
  const ownerId = getStoredWechatProfile()?.id;
  if (ownerId === undefined || groupId === '' || page.data.currentGroupRoleKind === 'guest') return;
  if (page.data.state !== 'ready') return;
  const businessMonth = getActiveBusinessMonth(page);
  const existing = page.monthResources.get(businessMonth) ?? page.monthCache.get(businessMonth);
  if (existing?.contactsIncomplete !== true) return;
  const hydrated = readWorkbenchCache(ownerId, groupId, businessMonth, Date.now(), {
    ignoreAge: true,
  });
  if (hydrated !== undefined && hydrated.contactsIncomplete !== true) {
    const result = { ...existing, ...hydrated, contactsIncomplete: false };
    page.monthResources.set(businessMonth, result);
    page.monthCache.set(businessMonth, result);
    const requestedMonths = getRequestedMonths(
      page.data.viewMode,
      page.data.businessMonth,
      page.data.weekStart,
    );
    if (applyMonthWindow(page, [result], requestedMonths))
      applyChangedViewPatch(page, createViewPatch(page));
    return;
  }
  const refreshKey = `${groupId}:${businessMonth}`;
  if (page.contactsRefreshRequested.has(refreshKey)) return;
  page.contactsRefreshRequested.add(refreshKey);

  const requestSerial = page.requestSerial;
  void readMonth(
    page,
    ownerId,
    groupId,
    businessMonth,
    requestSerial,
    createHolidayReader(page, [businessMonth]),
    { forceRefresh: true },
  )
    .then((result) => {
      if (!isCurrentRequest(page, requestSerial) || page.data.currentGroupId !== groupId) return;
      const requestedMonths = getRequestedMonths(
        page.data.viewMode,
        page.data.businessMonth,
        page.data.weekStart,
      );
      if (!applyMonthWindow(page, [result], requestedMonths)) return;
      applyChangedViewPatch(page, createViewPatch(page));
    })
    .catch((error: unknown) => {
      page.contactsRefreshRequested.delete(refreshKey);
      if ([401, 403].includes(getErrorStatus(error) ?? 0)) {
        failClosedAfterBackgroundRead(page, requestSerial, error);
        return;
      }
      // The month is already on screen; a failed refresh only means the detail
      // card keeps showing the short phone instead of becoming an error page.
    });
}

async function readMonth(
  page: WorkbenchPageInstance,
  ownerId: string,
  groupId: string,
  businessMonth: string,
  requestSerial: number,
  readHolidays: HolidayReader,
  options: { readonly forceRefresh: boolean; readonly preferCache?: boolean },
): Promise<MonthReadResult> {
  if (!isCurrentRequest(page, requestSerial)) throw new Error('Stale calendar read');
  const guest = page.data.currentGroupRoleKind === 'guest';
  const context = calendarContext(page);
  const existing = page.monthResources.get(businessMonth) ?? page.monthCache.get(businessMonth);
  const remember = (result: MonthReadResult) =>
    isCurrentRequest(page, requestSerial) && calendarContext(page) === context
      ? rememberMonthRead(page, businessMonth, result)
      : result;
  const reuseMonth = async (result: MonthReadResult): Promise<MonthReadResult> => {
    let holidays: HolidayReadModel;
    try {
      holidays = await readHolidays(Number(businessMonth.slice(0, 4)));
    } catch (error) {
      if (!canUseWorkbenchOfflineFallback(error)) throw error;
      // A failed holiday revision must not blank an already validated month
      // or promote its offline validity. A later read will retry the year.
      return { ...result, offline: true, prerendered: false };
    }
    return remember({ ...result, holidays, prerendered: false });
  };
  if (
    !guest &&
    !options.forceRefresh &&
    // A first-paint copy from storage is not evidence: it must survive the
    // server's own verdict before it can be reused without a read.
    !(existing?.prerendered === true && options.preferCache !== true) &&
    existing?.offline === false &&
    existing.context === context
  ) {
    return reuseMonth(existing);
  }

  // Incremental validation already proved this month is unchanged, so the
  // persisted copy is authoritative even if it is older than the offline TTL.
  if (!guest && !options.forceRefresh && options.preferCache === true) {
    const persisted = readWorkbenchCache(ownerId, groupId, businessMonth, Date.now(), {
      ignoreAge: true,
    });
    if (persisted !== undefined) {
      // Resolve the year through the version-aware reader: it answers from the
      // shared per-year cache without a request while the published version is
      // unchanged, and refetches the moment it is not.
      return reuseMonth({ ...persisted, context, offline: false });
    }
  }

  const [calendarResult, holidayResult] = await Promise.allSettled([
    guest
      ? client.getGroupGuestCalendar(groupId, businessMonth)
      : client.getCalendar(groupId, businessMonth),
    readHolidays(Number(businessMonth.slice(0, 4))),
  ]);
  if (calendarResult.status === 'rejected') {
    if (
      getErrorStatus(calendarResult.reason) === 403 &&
      isCurrentRequest(page, requestSerial) &&
      calendarContext(page) === context
    )
      clearWorkbenchGroupCaches(ownerId, groupId);
    if (guest || !canUseWorkbenchOfflineFallback(calendarResult.reason))
      throw calendarResult.reason;
    const cached = readWorkbenchCache(ownerId, groupId, businessMonth);
    if (cached !== undefined)
      return { ...cached, context, offline: true } satisfies MonthReadResult;
    throw calendarResult.reason;
  }
  if (
    holidayResult.status === 'rejected' &&
    (guest || !canUseWorkbenchOfflineFallback(holidayResult.reason))
  ) {
    throw holidayResult.reason;
  }
  const holidays =
    holidayResult.status === 'fulfilled'
      ? holidayResult.value
      : (readWorkbenchCache(ownerId, groupId, businessMonth)?.holidays ??
        emptyHoliday(Number(businessMonth.slice(0, 4))));
  const offline = holidayResult.status === 'rejected';
  if (
    !guest &&
    !offline &&
    isCurrentRequest(page, requestSerial) &&
    calendarContext(page) === context
  ) {
    writeWorkbenchCache(ownerId, groupId, businessMonth, calendarResult.value);
  }
  return remember({
    calendar: calendarResult.value,
    context,
    holidays,
    offline,
    savedAt: Date.now(),
  });
}

const MONTH_CACHE_LIMIT = 12;

/**
 * Remembers an online month read in the bounded cache (bounded so that a long
 * session cannot grow without limit) and returns the same result to the caller.
 */
function rememberMonthRead(
  page: WorkbenchPageInstance,
  businessMonth: string,
  result: MonthReadResult,
): MonthReadResult {
  if (result.offline) return result;
  page.monthCache.delete(businessMonth);
  page.monthCache.set(businessMonth, result);
  while (page.monthCache.size > MONTH_CACHE_LIMIT) {
    const oldest = page.monthCache.keys().next().value;
    if (oldest === undefined) break;
    page.monthCache.delete(oldest);
  }
  return result;
}

async function refreshWorkbenchWindow(
  page: WorkbenchPageInstance,
  options: { readonly validate?: boolean } = {},
): Promise<void> {
  const groupId = page.data.currentGroupId;
  if (groupId === '') return;
  // The first validation owns readiness and the subscription. Its completion
  // reconciles the visible window if the user moved to another period.
  if (page._openingWindowSerial === page.requestSerial) return;
  const requestedMonths = getRequestedMonths(
    page.data.viewMode,
    page.data.businessMonth,
    page.data.weekStart,
  );
  const ownerId = getStoredWechatProfile()?.id;
  if (ownerId === undefined) return;
  if (page.requestOwnerId !== ownerId) {
    await loadWorkbench(page, { forceRefresh: true });
    return;
  }
  const requestSerial = page.requestSerial + 1;
  page.requestSerial = requestSerial;
  page.requestOwnerId = ownerId;
  try {
    const restored =
      options.validate === true
        ? undefined
        : applyCachedMonthWindow(page, ownerId, groupId, requestedMonths, true);
    const plan =
      options.validate === true || restored !== undefined
        ? await planCalendarWindow(page, ownerId, groupId, requestedMonths, requestSerial, restored)
        : UNAVAILABLE_CALENDAR_WINDOW_PLAN;
    if (!isCurrentRequest(page, requestSerial) || (options.validate === true && !plan.available))
      return;
    const readHolidays = createHolidayReader(page, requestedMonths, {
      forceRefresh: false,
      versions: plan.holidayVersions,
    });
    const activeMonth = getActiveBusinessMonth(page);
    const staged = loadActiveThenAdjacent(requestedMonths, activeMonth, (businessMonth) =>
      readMonth(page, ownerId, groupId, businessMonth, requestSerial, readHolidays, {
        forceRefresh: plan.available && !plan.freshMonths.has(businessMonth),
        preferCache: plan.freshMonths.has(businessMonth),
      }),
    );
    const active = await staged.active;
    if (!isCurrentRequest(page, requestSerial) || page.data.currentGroupId !== groupId) return;
    const activeResult = confirmVisibleMonth(ownerId, groupId, active, plan);
    if (!applyMonthWindow(page, [activeResult], requestedMonths)) return;
    applyChangedViewPatch(page, {
      ...createViewPatch(page),
      canReLogin: false,
      errorMessage: '',
      offlineNotice: activeResult.offline ? '离线只读 · 显示最近一次成功读取的排班' : '',
      state: activeResult.offline ? 'offline' : 'ready',
    });
    ensureMonthContacts(page);
    await staged.adjacent
      .then((adjacentResults) => {
        if (!isCurrentRequest(page, requestSerial) || page.data.currentGroupId !== groupId) return;
        if (!applyMonthWindow(page, adjacentResults, requestedMonths)) return;
        const successful = new Set(
          [activeResult, ...adjacentResults]
            .filter((result) => !result.offline)
            .map((result) => result.calendar.businessMonth),
        );
        if (
          plan.cursor !== undefined &&
          requestedMonths.every((month) => plan.freshMonths.has(month) || successful.has(month))
        ) {
          writeWorkbenchCalendarCursor(ownerId, groupId, plan.cursor);
        }
        applyChangedViewPatch(page, createViewPatch(page));
      })
      .catch((error: unknown) => failClosedAfterBackgroundRead(page, requestSerial, error));
    if (isCurrentRequest(page, requestSerial)) startCalendarStream(page);
  } catch (error) {
    if (!isCurrentRequest(page, requestSerial)) return;
    if (options.validate === true && canUseWorkbenchOfflineFallback(error)) {
      page.setData({ offlineNotice: '离线只读 · 显示最近一次成功读取的排班', state: 'offline' });
      return;
    }
    failClosedAfterBackgroundRead(page, requestSerial, error);
  } finally {
    reconcileWorkbenchOwner(page, requestSerial);
  }
}

function applyMonthWindow(
  page: WorkbenchPageInstance,
  monthResults: readonly MonthReadResult[],
  requestedMonths: readonly string[],
): page is WorkbenchPageInstance & { calendar: CalendarReadModel; holidays: HolidayReadModel } {
  const merged = new Map(
    [...page.monthResources].filter(([, result]) => result.context === calendarContext(page)),
  );
  for (const result of monthResults)
    if (result.context === calendarContext(page)) merged.set(result.calendar.businessMonth, result);
  page.monthResources = new Map(
    requestedMonths.flatMap((businessMonth) => {
      const result = merged.get(businessMonth);
      return result === undefined ? [] : [[businessMonth, result] as const];
    }),
  );
  const activeMonth =
    page.data.viewMode === 'week' ? page.data.weekStart.slice(0, 7) : page.data.businessMonth;
  const activeResult = merged.get(activeMonth) ?? monthResults[0];
  if (activeResult === undefined) return false;
  page._calendarExpiresAt = (activeResult.savedAt ?? Date.now()) + WORKBENCH_CACHE_TTL_MS;
  const loadedResults = [...page.monthResources.values()];
  page.calendar = {
    ...activeResult.calendar,
    assignments: loadedResults.flatMap((result) => result.calendar.assignments),
    shiftTypes: mergeCalendarShiftTypes(
      activeResult.calendar,
      loadedResults.map((result) => result.calendar),
    ),
  };
  page.holidays = mergeHolidays(loadedResults, activeResult.holidays.year);
  return true;
}

function refreshView(page: WorkbenchPageInstance): void {
  setCalendarData(page, createViewPatch(page));
}

function setCalendarData(
  page: WorkbenchPageInstance,
  patch: Partial<WorkbenchPageData>,
  callback?: () => void,
): void {
  page.setData(patch, () => {
    syncDeferredListRendering(page);
    callback?.();
  });
}

/**
 * Drops patch keys whose value already equals the applied page data.
 *
 * The refreshed window re-renders the whole view model, but a cached month read
 * usually returns exactly what is already on screen: pushing ~100KB of identical
 * payload per swipe is what made new months feel slow to appear. Skipping equal
 * keys keeps the view identical while leaving the render queue free for the next
 * gesture.
 */
function createChangedViewPatch(
  page: WorkbenchPageInstance,
  patch: Partial<WorkbenchPageData>,
): Partial<WorkbenchPageData> {
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    const current = (page.data as unknown as Record<string, unknown>)[key];
    if (JSON.stringify(current) === JSON.stringify(value)) continue;
    changed[key] = value;
  }
  return changed as Partial<WorkbenchPageData>;
}

function applyChangedViewPatch(
  page: WorkbenchPageInstance,
  patch: Partial<WorkbenchPageData>,
  callback?: () => void,
): void {
  const changed = createPanelScopedPatch(page, createChangedViewPatch(page, patch));
  if (Object.keys(changed).length === 0) {
    callback?.();
    return;
  }
  setCalendarData(page, changed, callback);
}

/**
 * Turns the three panel rings inside a patch into path-scoped updates.
 *
 * The view model is rebuilt as a whole, but only the rotated slot or the cells
 * whose content changed need to cross the bridge; everything else stays as the
 * user currently sees it.
 */
function createPanelScopedPatch(
  page: WorkbenchPageInstance,
  patch: Partial<WorkbenchPageData>,
): Record<string, unknown> {
  const scoped: Record<string, unknown> = { ...patch };
  const rings = [
    ['monthPanels', 'cells'],
    ['weekPanels', 'days'],
    ['listPanels', 'days'],
  ] as const;
  for (const [field, childArrayKey] of rings) {
    const next = patch[field];
    if (!Array.isArray(next) || next.length === 0) continue;
    delete scoped[field];
    const previous = (page.data as unknown as Record<string, unknown>)[field];
    Object.assign(
      scoped,
      createPanelRingPatch(
        field,
        Array.isArray(previous) ? (previous as readonly Record<string, unknown>[]) : undefined,
        next as readonly Record<string, unknown>[],
        childArrayKey,
      ),
    );
  }
  return scoped;
}

function syncBusinessDate(page: WorkbenchPageInstance): void {
  const previous = page._businessDate;
  const current = getTodayBusinessDate();
  page._businessDate = current;
  if (previous === current) return;
  if (page.data.selectedDate === previous) {
    page.setData({
      businessMonth: current.slice(0, 7),
      selectedDate: current,
      weekStart: getWeekStartDate(current),
    });
  }
  refreshView(page);
}

async function loadCalendarPreferences(
  page: WorkbenchPageInstance,
  groupId: string,
): Promise<void> {
  const serial = ++page._calendarPreferenceSerial;
  const owner = getStoredWechatProfile()?.id;
  const guest = page.data.currentGroupRoleKind === 'guest';
  const current = () =>
    page.isVisible &&
    page._calendarPreferenceSerial === serial &&
    page.data.currentGroupId === groupId &&
    (page.data.currentGroupRoleKind === 'guest') === guest &&
    owner === getStoredWechatProfile()?.id;
  try {
    const preferences = guest
      ? await guestDisplaySettingsClient.getWithView(groupId)
      : await calendarPreferencesClient.get(groupId);
    if (!current()) return;
    page._groupMonthShiftTypeId = preferences.groupDefaultMonthShiftTypeId;
    const view =
      'effectiveView' in preferences ? preferences.effectiveView : preferences.groupDefaultView;
    if (!guest && owner !== undefined && (view === 'month' || view === 'week' || view === 'list')) {
      const selected = page.data.groups.find((group) => group.id === groupId);
      if (selected)
        rememberWorkbenchDisplay(owner, selected, {
          view,
          monthShiftTypeId: preferences.groupDefaultMonthShiftTypeId,
        });
    }
    if (
      !page._calendarViewInitialized &&
      (view === 'month' || view === 'week' || view === 'list')
    ) {
      const expandWeek = page.data.viewMode === 'week' && view !== 'week';
      page._calendarViewInitialized = true;
      const period = {
        businessMonth: page.data.businessMonth,
        selectedDate: page.data.selectedDate,
        weekStart: getWeekStartDate(page.data.selectedDate),
      };
      setCalendarData(page, {
        ...createViewPatch(page, period, false, view),
        viewMode: view,
        weekStart: period.weekStart,
      });
      if (expandWeek && page.data.workspaceReady.calendar) void refreshWorkbenchWindow(page);
      return;
    }
    refreshView(page);
  } catch (error) {
    if (current() && guest && getErrorStatus(error) === 403) {
      failClosedAfterBackgroundRead(page, page.requestSerial, error);
      return;
    }
    // Keep a same-context preference during an offline refresh; it is cleared on account/group changes.
    if (current() && page._groupMonthShiftTypeId === undefined)
      page.setData({
        announcement: '群组默认班种暂未读取，月历人员暂不显示；可切换周历或列表查看。',
      });
  }
}

function stopDutyRefresh(page: WorkbenchPageInstance): void {
  if (page._dutyTimer !== undefined) clearTimeout(page._dutyTimer);
  page._dutyTimer = undefined;
}

function scheduleDutyRefresh(page: WorkbenchPageInstance, boundary: number): void {
  stopDutyRefresh(page);
  if (!page.isVisible || page.data.activeWorkspace !== 'calendar' || boundary <= 0) return;
  page._dutyTimer = setTimeout(
    () => {
      page._dutyTimer = undefined;
      if (page.isVisible && page.data.activeWorkspace === 'calendar') refreshView(page);
    },
    Math.max(1, Math.min(86400000, boundary - Date.now())),
  );
}

function stopBusinessDateRefresh(page: WorkbenchPageInstance): void {
  if (page._businessDateTimer !== undefined) clearTimeout(page._businessDateTimer);
  page._businessDateTimer = undefined;
}

function scheduleBusinessDateRefresh(page: WorkbenchPageInstance): void {
  stopBusinessDateRefresh(page);
  const now = Date.now();
  const day = 86_400_000;
  page._businessDateTimer = setTimeout(
    () => {
      page._businessDateTimer = undefined;
      if (!page.isVisible) return;
      syncBusinessDate(page);
      void loadWorkbenchWithCapability(page);
      scheduleBusinessDateRefresh(page);
    },
    day - (now % day),
  );
}

function createViewPatch(
  page: WorkbenchPageInstance,
  period: Pick<WorkbenchPageData, 'businessMonth' | 'selectedDate' | 'weekStart'> = page.data,
  selectionOnly = false,
  viewScope: WorkbenchView = page.data.viewMode,
  groupName = page.data.currentGroupName,
): Partial<WorkbenchPageData> {
  if (page.calendar === undefined || page.holidays === undefined) return {};
  const filters: WorkbenchFilters = {
    membershipIds: page.data.filterMembershipIds,
    onlyChanges: page.data.filterOnlyChanges,
    roleIds: page.data.filterRoleIds,
    shiftTypeIds: page.data.filterShiftTypeIds,
  };
  const view = createWorkbenchViewModel(
    page.calendar,
    page.holidays,
    period.selectedDate,
    period.businessMonth,
    period.weekStart,
    filters,
    getTodayBusinessDate(),
    {
      view: selectionOnly ? 'details' : viewScope,
      nursePreset: isNurseCalendarGroup(groupName),
      effectiveMonthShiftTypeId: page._groupMonthShiftTypeId ?? null,
      monthPreferencePending: page._groupMonthShiftTypeId === undefined,
    },
  );
  scheduleDutyRefresh(page, view.nextDutyBoundary);
  const detailsPatch: Partial<WorkbenchPageData> = {
    compactEvents: view.selectedDetails.reduce((count, group) => count + group.rows.length, 0) > 1,
    selectedCountLabel: `${view.selectedDetails.length} 个班种`,
    selectedDetails: view.selectedDetails,
    selectedLabel: view.selectedLabel,
    shiftCardExpansion: reconcileShiftCardExpansion(
      page.data.shiftCardExpansion,
      [
        getStoredWechatProfile()?.id ?? '',
        page.data.currentGroupId,
        period.selectedDate,
        page.data.viewMode,
        page.data.activeWorkspace,
      ],
      view.selectedDetails,
    ),
    detailExpansion: reconcileDetailExpansion(
      page.data.detailExpansion,
      [getStoredWechatProfile()?.id ?? '', page.data.currentGroupId, period.selectedDate],
      view.selectedDetails,
    ),
  };
  if (selectionOnly) {
    const selectionPatch: Record<string, unknown> = {};
    page.data.weekPanels.forEach((panel, i) =>
      panel.days.forEach((day, j) => {
        const selected = panel.relative === 0 && day.businessDate === period.selectedDate;
        if (selected !== day.isSelected)
          selectionPatch[`weekPanels[${i}].days[${j}].isSelected`] = selected;
      }),
    );
    page.data.monthPanels.forEach((panel, i) =>
      panel.cells.forEach((cell, j) => {
        const selected =
          panel.relative === 0 && cell.isCurrentMonth && cell.businessDate === period.selectedDate;
        if (selected !== cell.isSelected)
          selectionPatch[`monthPanels[${i}].cells[${j}].isSelected`] = selected;
      }),
    );
    return { ...detailsPatch, ...selectionPatch };
  }
  // Selection and work-state refreshes do not change the intrinsic weekly content.
  // Keep the measured height until content/width actually changes, rather than
  // flashing the conservative estimate again before every selector-query result.
  const weekSignature = JSON.stringify([
    page.data.currentGroupId,
    getStoredWechatProfile()?.id ?? '',
    wx.getWindowInfo().windowWidth,
    view.weekPanels
      .filter((panel) => panel.relative === 0)
      .map((panel) => [
        panel.key,
        panel.days.map((day) => [
          day.holiday,
          day.isWorkday,
          day.shiftGroups.map((group) => [
            group.abbreviation,
            group.duties.map((duty) => [duty.name, duty.markers]),
          ]),
        ]),
      ]),
  ]);
  if (viewScope === 'week' && weekSignature !== page._weekLayoutSignature) {
    page._weekLayoutSignature = weekSignature;
    const cached = page._weekHeightCache?.get(weekSignature);
    page._weekLayoutHeight = cached ?? Math.max(112, (view.weekPanels[1]?.height ?? 112) + 20);
    if (cached === undefined) {
      page._weekHeightCache ??= new Map();
      page._weekHeightCache.set(weekSignature, page._weekLayoutHeight);
      if (page._weekHeightCache.size > 24)
        page._weekHeightCache.delete(page._weekHeightCache.keys().next().value!);
    }
  }
  const logicalMonthPanelHeights = view.monthPanels.map((panel) => (panel.cells.length / 7) * 62);
  const monthRing = createMonthRing(
    view.monthPanels.map((panel) => ({ ...panel, rowHeight: 62 })),
    logicalMonthPanelHeights,
    page.monthRingSlot,
  );
  // Only the visible branch renders its panels; the other branches are rebuilt
  // whenever the user switches views, so carrying them here only slows the patch
  // that the current gesture depends on.
  const panelPatch: Partial<WorkbenchPageData> =
    viewScope === 'month'
      ? { gridHeight: ((view.monthPanels[1]?.cells.length ?? 35) / 7) * 62, ...monthRing }
      : viewScope === 'week'
        ? {
            weekGridHeight: page._weekLayoutHeight,
            weekPanels: mapCalendarPeriodRing(view.weekPanels, page.weekRingSlot),
          }
        : {
            listPanels: prepareDeferredListPanels(
              view.listPanels,
              page.data.viewMode === 'list' ? page.data.listPanels : [],
              page.data.listScrollTarget,
              page,
            ),
          };
  return {
    compactEvents: view.selectedDetails.reduce((count, group) => count + group.rows.length, 0) > 1,
    shiftCardExpansion: reconcileShiftCardExpansion(
      page.data.shiftCardExpansion,
      [
        getStoredWechatProfile()?.id ?? '',
        page.data.currentGroupId,
        period.selectedDate,
        page.data.viewMode,
        page.data.activeWorkspace,
      ],
      view.selectedDetails,
    ),
    ...panelPatch,
    monthLabel: view.monthLabel,
    selectedCountLabel: `${view.selectedDetails.length} 个班种`,
    selectedDetails: view.selectedDetails,
    detailExpansion: reconcileDetailExpansion(
      page.data.detailExpansion,
      [getStoredWechatProfile()?.id ?? '', page.data.currentGroupId, period.selectedDate],
      view.selectedDetails,
    ),
    selectedLabel: view.selectedLabel,
  };
}

function finishMonthShift(page: WorkbenchPageInstance, continues: boolean): void {
  flushPendingScrollTarget(page);
  const month = page.selectComponent('#workbench-month');
  if (continues && month?.continueQueuedShift !== undefined) {
    month.continueQueuedShift();
    return;
  }
  void refreshWorkbenchWindow(page);
}

function commitPeriodShift(
  page: WorkbenchPageInstance,
  view: 'list' | 'week',
  delta: number,
  target?: string,
): void {
  const today = getTodayBusinessDate();
  const weekStart =
    view === 'week'
      ? (target ?? addWeeks(page.data.weekStart, delta))
      : getWeekStartDate(`${target ?? addBusinessMonths(page.data.businessMonth, delta)}-01`);
  const businessMonth =
    view === 'week'
      ? getBusinessMonthOf(weekStart)
      : (target ?? addBusinessMonths(page.data.businessMonth, delta));
  const selectedDate =
    target !== undefined
      ? today
      : view === 'week'
        ? addWeeks(page.data.selectedDate, delta)
        : retargetSelectedDateToMonth(page.data.selectedDate, businessMonth);
  const period = { businessMonth, selectedDate, weekStart };
  if (view === 'week') {
    setCalendarData(
      page,
      {
        ...createViewPatch(page, period, false, 'week'),
        announcement: delta < 0 ? '已切换到上一周。' : '已切换到下一周。',
        businessMonth,
        periodSwiperDuration: 260,
        selectedDate,
        weekStart,
        weekSwiperCurrent: page.weekRingSlot,
      },
      () => finishCircularWeekShift(page),
    );
    return;
  }
  setCalendarData(
    page,
    {
      ...createViewPatch(page, period, false, 'list'),
      announcement: delta < 0 ? '已切换到上个月。' : '已切换到下个月。',
      businessMonth,
      listSwiperCurrent: 1,
      periodSwiperDuration: 0,
      selectedDate,
      weekStart,
      weekSwiperCurrent: page.data.weekSwiperCurrent,
    },
    () => {
      flushPendingScrollTarget(page);
      continuePeriodShift(page, view);
    },
  );
}

function getRequestedMonths(
  view: WorkbenchView,
  businessMonth: string,
  weekStart: string,
): readonly string[] {
  const initialMonth = getTodayBusinessDate().slice(0, 7);
  const requestedMonths = new Set<string>([initialMonth]);
  if (view === 'week') {
    for (const relative of [-1, 0, 1] as const) {
      for (const month of getWeekBusinessMonths(addWeeks(weekStart, relative))) {
        requestedMonths.add(month);
      }
    }
  } else {
    // One more month on each side than the ring renders: a fast burst can cross
    // the whole ring before the settle refresh runs, and the extra months are
    // read in the background so the first paint is not delayed.
    for (const relative of [-3, -2, -1, 0, 1, 2, 3] as const) {
      requestedMonths.add(addBusinessMonths(businessMonth, relative));
    }
  }
  return [...requestedMonths];
}

function createHolidayReader(
  page: WorkbenchPageInstance,
  requestedMonths: readonly string[],
  options: {
    readonly forceRefresh: boolean;
    readonly versions?: ReadonlyMap<number, number> | undefined;
  } = { forceRefresh: false },
): HolidayReader {
  const requestsByYear = new Map<number, Promise<HolidayReadModel> | undefined>(
    [...new Set(requestedMonths.map((businessMonth) => Number(businessMonth.slice(0, 4))))].map(
      (year) => [year, undefined],
    ),
  );
  return (year) => {
    const existing = requestsByYear.get(year) ?? page.holidayReads.get(year);
    if (existing !== undefined) return existing;
    if (!options.forceRefresh) {
      const expectedVersion = options.versions?.get(year);
      const persisted = readPersistentHolidays(year, Date.now(), {
        ...(expectedVersion === undefined ? {} : { expectedVersion }),
      });
      if (persisted !== undefined) {
        const resolved = Promise.resolve(persisted);
        requestsByYear.set(year, resolved);
        page.holidayReads.set(year, resolved);
        return resolved;
      }
    }
    const request = client.getHolidays(year).then((holidays) => {
      writePersistentHolidays(year, holidays, Date.now(), options.versions?.get(year));
      return holidays;
    });
    requestsByYear.set(year, request);
    page.holidayReads.set(year, request);
    // A failed year must stay retryable; the original promise still rejects for
    // whoever awaits it.
    void request.catch(() => {
      if (page.holidayReads.get(year) === request) page.holidayReads.delete(year);
    });
    return request;
  };
}

function getSwiperDelta(current: number): -1 | 0 | 1 {
  return current === 0 ? -1 : current === 2 ? 1 : 0;
}

function startPeriodSwiper(
  page: WorkbenchPageInstance,
  view: 'list' | 'week',
  delta: -1 | 1,
): void {
  if (view === 'week') {
    startCircularWeekSwiper(page, delta);
    return;
  }
  const current = page.data.listSwiperCurrent;
  if (page.periodShiftActive !== undefined || current !== 1) {
    page.periodShiftQueue = clampPeriodShiftQueue(page.periodShiftQueue + delta);
    return;
  }
  page.periodShiftActive = 'list';
  page.setData({
    periodSwiperDuration: 260,
    listSwiperCurrent: delta < 0 ? 0 : 2,
  });
}

function readCircularWeekPagerState(page: WorkbenchPageInstance): CalendarPeriodPagerState {
  return {
    activeSlot: page.weekRingSlot,
    steps: page.weekSteps,
    queuedDelta: page.periodShiftQueue,
    shiftPending: page.periodShiftCommitPending,
    swiperSlot: page.weekSwiperSlot,
    targetSlot: page.weekShiftTargetSlot,
  };
}

function writeCircularWeekPagerState(
  page: WorkbenchPageInstance,
  state: CalendarPeriodPagerState,
): void {
  page.weekRingSlot = state.activeSlot;
  page.weekSteps = state.steps;
  page.periodShiftQueue = state.queuedDelta;
  page.periodShiftCommitPending = state.shiftPending;
  page.weekSwiperSlot = state.swiperSlot;
  page.weekShiftTargetSlot = state.targetSlot;
  page.periodShiftActive =
    state.targetSlot === undefined && !state.shiftPending ? undefined : 'week';
}

function startCircularWeekSwiper(page: WorkbenchPageInstance, delta: -1 | 1): void {
  const state = readCircularWeekPagerState(page);
  const request = requestCalendarPeriodShift(state, delta);
  writeCircularWeekPagerState(page, state);
  if (!request.started) return;
  page.setData({
    periodSwiperDuration: 260,
    weekSwiperCurrent: request.targetSlot,
  });
}

function handleCircularWeekSwiperFinish(page: WorkbenchPageInstance, current: number): void {
  if (!isCalendarPeriodSlot(current)) return;
  const state = readCircularWeekPagerState(page);
  const committed = commitCalendarPeriodSwipe(state, current);
  writeCircularWeekPagerState(page, state);
  if (committed === undefined) return;
  const target = page.pendingWeekTarget;
  page.pendingWeekTarget = undefined;
  commitPeriodShift(page, 'week', committed.delta, target);
}

function finishCircularWeekShift(page: WorkbenchPageInstance): void {
  const state = readCircularWeekPagerState(page);
  const settled = finishCalendarPeriodShift(state);
  writeCircularWeekPagerState(page, state);
  flushPendingScrollTarget(page);
  if (settled.adopt !== undefined) {
    // The user swiped the week again while the previous patch was applying;
    // adopt the queued step instead of leaving the ring anchored elsewhere.
    commitPeriodShift(page, 'week', settled.adopt.delta);
    return;
  }
  if (settled.continues) {
    const delta = takeQueuedCalendarPeriodShift(state);
    writeCircularWeekPagerState(page, state);
    if (delta !== 0) {
      startCircularWeekSwiper(page, delta);
      return;
    }
  }
  void refreshWorkbenchWindow(page);
}

function continuePeriodShift(page: WorkbenchPageInstance, view: 'list' | 'week'): void {
  page.periodShiftActive = undefined;
  page.periodShiftCommitPending = false;
  const queuedDelta = page.periodShiftQueue;
  if (queuedDelta === 0) {
    page.setData({ periodSwiperDuration: 260 });
    void refreshWorkbenchWindow(page);
    return;
  }
  const delta: -1 | 1 = queuedDelta < 0 ? -1 : 1;
  page.periodShiftQueue = queuedDelta - delta;
  page.setData({ periodSwiperDuration: 260 }, () => startPeriodSwiper(page, view, delta));
}

function clampPeriodShiftQueue(value: number): number {
  return Math.max(-6, Math.min(6, value));
}

function startLocateTransition(
  page: WorkbenchPageInstance,
  view: WorkbenchView,
  delta: -1 | 1,
  period: Pick<WorkbenchPageData, 'businessMonth' | 'selectedDate' | 'weekStart'>,
): void {
  const patch = createViewPatch(page, period, false, view);
  const targetIndex: 0 | 2 = delta < 0 ? 0 : 2;
  if (view === 'month') {
    const monthTargetSlot = getAdjacentMonthSlot(page.monthRingSlot, delta);
    const targetPanel = patch.monthPanels?.[page.monthRingSlot];
    const targetHeight = patch.gridHeight;
    if (
      targetPanel === undefined ||
      targetHeight === undefined ||
      page.data.monthPanels.length !== 3
    ) {
      applyTodayLocation(page);
      return;
    }
    const monthPanels = [...page.data.monthPanels];
    const monthPanelHeights = [...page.data.monthPanelHeights];
    monthPanels[monthTargetSlot] = { ...targetPanel, relative: delta, slot: monthTargetSlot };
    monthPanelHeights[monthTargetSlot] = targetHeight;
    page.setData({ monthPanelHeights, monthPanels }, () => {
      const month = page.selectComponent('#workbench-month');
      if (month?.startProgrammaticShift !== undefined) {
        month.startProgrammaticShift(delta, targetHeight);
      } else {
        applyTodayLocation(page);
      }
    });
    return;
  }

  if (view === 'week') {
    const targetPanel = patch.weekPanels?.[page.weekRingSlot];
    if (targetPanel === undefined || page.data.weekPanels.length !== 3) {
      applyTodayLocation(page);
      return;
    }
    const weekPanels = [...page.data.weekPanels];
    const targetSlot = getAdjacentCalendarPeriodSlot(page.weekRingSlot, delta);
    weekPanels[targetSlot] = { ...targetPanel, relative: delta };
    page.setData({ weekPanels }, () => startPeriodSwiper(page, 'week', delta));
    return;
  }

  const targetPanel = patch.listPanels?.[1];
  if (targetPanel === undefined || page.data.listPanels.length !== 3) {
    applyTodayLocation(page);
    return;
  }
  const listPanels = [...page.data.listPanels];
  listPanels[targetIndex] = { ...targetPanel, relative: delta };
  page.setData({ listPanels }, () => startPeriodSwiper(page, 'list', delta));
}

function selectBusinessDate(page: WorkbenchPageInstance, businessDate: string): void {
  const period = {
    businessMonth: page.data.businessMonth,
    selectedDate: businessDate,
    weekStart: page.data.weekStart,
  };
  page.setData({
    ...createViewPatch(page, period, true),
    announcement: `已选择 ${formatDateLabel(businessDate)}。`,
    selectedDate: businessDate,
  });
}

function applyTodayLocation(page: WorkbenchPageInstance): void {
  const today = getTodayBusinessDate();
  const initialMonth = today.slice(0, 7);
  page.monthLocateTarget = undefined;
  page.pendingListTarget = undefined;
  page.pendingScrollTarget = undefined;
  page.pendingWeekTarget = undefined;
  const period = {
    businessMonth: initialMonth,
    selectedDate: today,
    weekStart: getWeekStartDate(today),
  };
  setCalendarData(
    page,
    {
      ...createViewPatch(page, period),
      ...period,
    },
    () => {
      // The locate button sits inside the calendar card, so the calendar is
      // already on screen; scrolling the page here only pulled the content up by
      // the content's top padding. Only the list view has a row to reveal.
      if (page.data.viewMode === 'list') scrollToTarget(page, `list-day-${today}`);
    },
  );
}

function flushPendingScrollTarget(page: WorkbenchPageInstance): void {
  const target = page.pendingScrollTarget;
  if (target === undefined) return;
  page.pendingScrollTarget = undefined;
  scrollToTarget(page, target);
}

function scrollToTarget(page: WorkbenchPageInstance, target: string): void {
  if (target.startsWith('list-day-')) {
    page.setData({ listScrollTarget: '' }, () => page.setData({ listScrollTarget: target }));
    return;
  }
  page.setData({ scrollTarget: '' }, () => page.setData({ scrollTarget: target }));
}

function resolveFilterDropdownDirection(
  page: WorkbenchPageInstance,
  field: Exclude<FilterField, ''>,
): void {
  const optionCount =
    field === 'role'
      ? page.data.filterRoleOptions.length
      : field === 'shift'
        ? page.data.filterShiftTypeOptions.length
        : page.data.filterMemberOptions.length;
  const optionsHeight = Math.min(148, Math.max(46, optionCount * 44 + 2));
  wx.createSelectorQuery()
    .select(`#filter-${field}-trigger`)
    .boundingClientRect()
    .select('.filter-sheet')
    .boundingClientRect()
    .exec((results) => {
      if (page.data.filterOpenField !== field) return;
      const trigger = results[0];
      const sheet = results[1];
      if (trigger === undefined || trigger === null || sheet === undefined || sheet === null)
        return;
      const spaceBelow = sheet.bottom - 68 - trigger.bottom;
      const spaceAbove = trigger.top - sheet.top - 54;
      page.setData({
        filterDropdownDirection:
          spaceBelow >= optionsHeight || spaceBelow >= spaceAbove ? 'down' : 'up',
      });
    });
}

function createShellLayoutPatch(): Pick<
  WorkbenchPageData,
  | 'groupMenuPortalStyle'
  | 'shellActionsStyle'
  | 'shellHeaderHeight'
  | 'shellHeaderStyle'
  | 'workspaceViewportStyle'
> {
  const windowInfo = wx.getWindowInfo();
  const capsule = wx.getMenuButtonBoundingClientRect();
  const statusBarHeight = Math.max(0, windowInfo.statusBarHeight ?? windowInfo.safeArea?.top ?? 0);
  const hasCapsule =
    capsule.width > 0 &&
    capsule.height > 0 &&
    capsule.left > 0 &&
    capsule.right <= windowInfo.windowWidth;
  const contentTop = statusBarHeight + 8;
  const shellHeaderHeight = Math.ceil(statusBarHeight + 64);
  const actionsTop = hasCapsule ? Math.max(statusBarHeight + 4, capsule.top - 4) : contentTop;
  const actionsRight = hasCapsule ? windowInfo.windowWidth - capsule.left + 4 : 10;
  const headerRightPadding = actionsRight + 90;
  const safeAreaBottom = Math.max(
    0,
    windowInfo.windowHeight - (windowInfo.safeArea?.bottom ?? windowInfo.windowHeight),
  );
  const bottomNavHeight = 70 + safeAreaBottom;
  const workspaceViewportHeight = Math.max(
    1,
    Math.floor(windowInfo.windowHeight - shellHeaderHeight - bottomNavHeight),
  );
  return {
    groupMenuPortalStyle: `top:${contentTop + 34}px;left:12px;`,
    shellActionsStyle: `right:${actionsRight}px;top:${actionsTop}px;bottom:auto;`,
    shellHeaderHeight,
    shellHeaderStyle: `height:${shellHeaderHeight}px;min-height:${shellHeaderHeight}px;padding-top:${contentTop}px;padding-right:${headerRightPadding}px;`,
    workspaceViewportStyle: `top:${shellHeaderHeight}px;height:${workspaceViewportHeight}px;`,
  };
}

function toggleFilterOption(
  page: WorkbenchPageInstance,
  idsKey: 'filterMembershipIds' | 'filterRoleIds' | 'filterShiftTypeIds',
  optionsKey: 'filterMemberOptions' | 'filterRoleOptions' | 'filterShiftTypeOptions',
  value: string,
): void {
  const current = page.data[idsKey];
  const ids = current.includes(value)
    ? current.filter((candidate) => candidate !== value)
    : [...current, value];
  page.setData(
    {
      [idsKey]: ids,
      [optionsKey]: setSelectedOptions(page.data[optionsKey], ids),
    } as Partial<WorkbenchPageData>,
    () => {
      syncFilterPresentation(page);
      refreshView(page);
    },
  );
}

function syncFilterPresentation(page: WorkbenchPageInstance): void {
  page.setData({
    activeFilterCount:
      Number(page.data.filterOnlyChanges) +
      Number(page.data.filterRoleIds.length > 0) +
      Number(page.data.filterShiftTypeIds.length > 0) +
      Number(page.data.filterMembershipIds.length > 0),
    filterMemberSummary: getFilterSummary(
      page.data.filterMemberOptions,
      page.data.filterMembershipIds,
      '全部成员',
    ),
    filterRoleSummary: getFilterSummary(
      page.data.filterRoleOptions,
      page.data.filterRoleIds,
      '全部岗位',
    ),
    filterShiftTypeSummary: getFilterSummary(
      page.data.filterShiftTypeOptions,
      page.data.filterShiftTypeIds,
      '全部班种',
    ),
  });
}

function getFilterSummary(
  options: readonly FilterOption[],
  selectedIds: readonly string[],
  emptyLabel: string,
): string {
  if (selectedIds.length === 0) return emptyLabel;
  const labels = options
    .filter((option) => selectedIds.includes(option.value))
    .map((option) => option.label);
  if (labels.length === 0) return `${selectedIds.length} 项`;
  return labels.length === 1 ? (labels[0] ?? emptyLabel) : `${labels[0]}等 ${labels.length} 项`;
}

function createFilterOptions(
  source: readonly {
    readonly id?: string;
    readonly label?: string;
    readonly name?: string;
    readonly value?: string;
  }[],
  selectedIds: readonly string[],
): readonly FilterOption[] {
  return source.flatMap((item) => {
    const value = item.value ?? item.id;
    const label = item.label ?? item.name;
    return value === undefined || label === undefined
      ? []
      : [{ label, selected: selectedIds.includes(value), value }];
  });
}

function setSelectedOptions(
  options: readonly FilterOption[],
  selectedIds: readonly string[],
): readonly FilterOption[] {
  return options.map((option) => ({ ...option, selected: selectedIds.includes(option.value) }));
}

function mergeHolidays(
  results: readonly { readonly holidays: HolidayReadModel }[],
  activeYear: number,
): HolidayReadModel {
  const dates = new Map<string, HolidayReadModel['dates'][number]>();
  for (const result of results) {
    for (const holiday of result.holidays.dates) dates.set(holiday.date, holiday);
  }
  return {
    confirmed: results.every((result) => result.holidays.confirmed),
    dates: [...dates.values()],
    year: activeYear,
  };
}

function calendarContext(page: WorkbenchPageInstance): string {
  return JSON.stringify([
    page.requestOwnerId,
    page.data.currentGroupId,
    page.data.currentGroupRoleKind,
  ]);
}

function clearWorkbenchAccess(page: WorkbenchPageInstance): void {
  resetCalendarContext(page, true);
  stopNotificationPolling(page);
  page.notificationRequestSerial += 1;
  page.platformAccessCheck = undefined;
  page.setData({
    currentGroupId: '',
    currentGroupName: '正在读取群组',
    currentGroupRole: '',
    currentGroupRoleKind: 'member',
    currentGroupIsDeveloperAdmin: false,
    currentGroupVersion: 0,
    groups: [],
    directoryPermissionContextReady: false,
    canManageScheduleTools: false,
    canOpenGroupSettings: false,
    toolAccess: createWorkbenchToolAccess(undefined, getClientCapabilitySnapshot()),
    workflowPanelsMounted: false,
  });
}

function resetCalendarContext(page: WorkbenchPageInstance, resetView = false): void {
  page._openingWindowSerial = undefined;
  page._calendarExpiresAt = undefined;
  stopDeferredListRendering(page);
  stopCalendarStream(page);
  page._weekLayoutSignature = '';
  page._weekHeightCache?.clear();
  page._groupMonthShiftTypeId = undefined;
  if (resetView) page._calendarViewInitialized = false;
  page._calendarPreferenceSerial += 1;
  stopDutyRefresh(page);
  page.calendar = undefined;
  page.holidays = undefined;
  page.monthResources.clear();
  page.monthCache.clear();
  page.holidayReads.clear();
  page.contactsRefreshRequested.clear();
  page.monthRingSlot = 1;
  page.weekRingSlot = 1;
  page.weekShiftTargetSlot = undefined;
  page.monthLocateTarget = undefined;
  page.pendingListTarget = undefined;
  page.pendingScrollTarget = undefined;
  page.pendingWeekTarget = undefined;
  page.periodShiftActive = undefined;
  page.periodShiftCommitPending = false;
  page.periodShiftQueue = 0;
  invalidateShiftEventRequest(page);
  page.setData({
    state: 'loading',
    ...(resetView ? { viewMode: 'month' as const } : {}),
    errorMessage: '',
    offlineNotice: '',
    announcement: '',
    monthPanels: [],
    weekPanels: [],
    listPanels: [],
    selectedDetails: [],
    selectedCountLabel: '0 个班种',
    detailExpansion: reconcileDetailExpansion(undefined, [], []),
    activeFilterCount: 0,
    filterOpen: false,
    filterOpenField: '',
    filterOnlyChanges: false,
    filterMembershipIds: [],
    filterRoleIds: [],
    filterShiftTypeIds: [],
    filterMemberOptions: [],
    filterRoleOptions: [],
    filterShiftTypeOptions: [],
    filterMemberSummary: '全部成员',
    filterRoleSummary: '全部岗位',
    filterShiftTypeSummary: '全部班种',
    notificationSheetOpen: false,
    notificationUnreadCount: 0,
    ...emptyShiftEventDataPatch(),
  });
}

function isCurrentRequest(page: WorkbenchPageInstance, requestSerial: number): boolean {
  return (
    page.isVisible &&
    page.requestSerial === requestSerial &&
    page.requestOwnerId === getStoredWechatProfile()?.id
  );
}

function getActiveBusinessMonth(page: WorkbenchPageInstance): string {
  return page.data.viewMode === 'week' ? page.data.weekStart.slice(0, 7) : page.data.businessMonth;
}

function getErrorStatus(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error
    ? (error as { readonly status?: number }).status
    : undefined;
}

function failClosedAfterBackgroundRead(
  page: WorkbenchPageInstance,
  requestSerial: number,
  error: unknown,
): void {
  reconcileWorkbenchOwner(page, requestSerial);
  if (!isCurrentRequest(page, requestSerial)) return;
  if ([401, 403].includes(getErrorStatus(error) ?? 0)) clearWorkbenchAccess(page);
  else resetCalendarContext(page);
  page.setData({
    canReLogin: isAuthRequired(error),
    errorMessage: getReadErrorMessage(error),
    state: 'error',
  });
}

function formatRole(group: Pick<GroupSummary, 'isDeveloperAdmin' | 'role'>): string {
  if (group.role !== 'guest' && group.isDeveloperAdmin === true) return '后台管理员';
  return group.role === 'owner'
    ? '群主'
    : group.role === 'administrator'
      ? '管理员'
      : group.role === 'guest'
        ? '访客'
        : '成员';
}

function emptyHoliday(year: number): HolidayReadModel {
  return { confirmed: false, dates: [], year };
}

function getReadErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { readonly code?: string }).code;
    if (code === 'AUTH_REQUIRED' || code === 'AUTHENTICATION_REQUIRED')
      return '登录状态已失效，请重新登录。';
    if (code === 'NETWORK_ERROR') return '网络连接失败；没有可用的离线排班缓存。';
  }
  if (error instanceof ClientCapabilityDisabledError) return error.message;
  if (getErrorStatus(error) === 403 || getErrorStatus(error) === 404)
    return '此群的访问权限已失效，请刷新群组后重试。';
  if (getErrorStatus(error) === 401) return '登录状态已失效，请重新登录。';
  return '排班暂时无法加载，请检查网络连接后重试。';
}

function isAuthRequired(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (('code' in error &&
      ((error as { readonly code?: string }).code === 'AUTH_REQUIRED' ||
        (error as { readonly code?: string }).code === 'AUTHENTICATION_REQUIRED')) ||
      ('status' in error && (error as { readonly status?: number }).status === 401))
  );
}
