import {
  ClientCoreError,
  type NotificationPreferencesClient,
  type P9InsightsActionsClient,
} from '@schedule/client-core';
import type {
  NotificationRecord,
  WechatNotificationKinds,
  WechatNotificationKindsPatch,
} from '@schedule/contracts';
import {
  canManageNotificationSettings,
  formatNotificationTime,
  formatReminderHours,
  getNotificationLabel,
  getNotificationTone,
  getReminderHoursMode,
  parseReminderHoursInput,
  resolveReminderHours,
  type NotificationTone,
  type ReminderHoursMode,
} from '@schedule/presentation-core';
import {
  ClientCapabilityDisabledError,
  getClientCapabilitySnapshot,
  requireClientCapability,
} from '../../../../app/client-capability-store.js';
import {
  createRuntimeNotificationPreferencesClient,
  createRuntimeP9InsightsActionsClient,
} from '../../../../platform/client-core-calendar.js';
import {
  requestWechatSubscriptions,
  WechatSubscriptionError,
  type WechatSubscriptionGrant,
  type WechatSubscriptionStatus,
} from '../../../../platform/wechat-subscription.js';
import {
  loadWechatSubscriptionConfiguration,
  type WechatSubscriptionConfiguration,
  type WechatSubscriptionKind,
} from '../../../../platform/wechat-notification-client.js';
import { captureSubscriptionDiagnosticRecorder } from '../../../../platform/subscription-diagnostics.js';
import {
  clearInfoMessageTimer,
  scheduleInfoMessageExpiry,
  type InfoMessageHost,
} from '../../../../platform/info-message-lifetime.js';
import { recordMiniTelemetryBoundary } from '../../../../platform/telemetry.js';
import {
  getStoredWechatToken,
  getWechatRequestAuthentication,
} from '../../../../platform/wechat-identity.js';
import { createWorkbenchReadClient } from '../../../../platform/workbench-read.js';

const subscriptionLabels = {
  dutyReminder: '值班提醒',
  business: '排班更新',
  swap: '换班通知',
  dutyAdjustment: '加扣班通知',
  leave: '请假通知',
} as const;

const wechatSubscriptionKindValues = Object.keys(subscriptionLabels) as WechatSubscriptionKind[];

const wechatSubscriptionStatusLabels = {
  accepted: '本次已授权',
  blocked: '不可用',
  filtered: '被微信过滤',
  rejected: '本次未授权',
} as const;

const defaultWechatKinds: WechatNotificationKinds = {
  business: true,
  dutyAdjustment: true,
  dutyReminder: true,
  leave: true,
  swap: true,
};

interface WechatKindRow {
  readonly checked: boolean;
  readonly configured: boolean;
  readonly kind: WechatSubscriptionKind;
  readonly label: string;
  readonly statusLabel: string;
}

/** 每一类微信提醒：中文名 + 独立开关 + 本次授权结果，未配置模板时只读提示。 */
function createWechatKindRows(
  kinds: WechatNotificationKinds | undefined,
  configuration: WechatSubscriptionConfiguration | undefined,
  statusOverrides: Readonly<Partial<Record<WechatSubscriptionKind, string>>> = {},
  enabled = true,
  preview?: WechatKindPreview | undefined,
): readonly WechatKindRow[] {
  return wechatSubscriptionKindValues.map((kind) => {
    const configured = !!configuration?.[kind];
    // 旧的“接收微信提醒”总开关已移除；历史关闭状态按全部关闭呈现，打开任一类时会重新打开。
    const stored = configured && enabled !== false && (kinds?.[kind] ?? true) !== false;
    // 保存中的那一类先按用户点击的结果绘制，失败时清掉预览自动回滚。
    const checked = configured && (preview?.kind === kind ? preview.checked : stored);
    return {
      checked,
      configured,
      kind,
      label: subscriptionLabels[kind],
      statusLabel:
        statusOverrides[kind] ?? (configured ? (checked ? '已开启' : '已关闭') : '暂未配置'),
    };
  });
}

interface WechatKindPreview {
  readonly checked: boolean;
  readonly kind: WechatSubscriptionKind;
}

type NotificationState = 'disabled' | 'empty' | 'error' | 'loading' | 'ready';

interface NotificationCard {
  readonly body: string;
  readonly createdAtLabel: string;
  readonly id: string;
  readonly isRead: boolean;
  readonly title: string;
  readonly typeLabel: string;
  readonly typeTone: NotificationTone;
}

interface NotificationsPageData {
  readonly wechatKindRows: readonly WechatKindRow[];
  readonly wechatKindBusy: string;
  readonly actionBusyId: string;
  readonly canManageGroupSettings: boolean;
  readonly embedded: boolean;
  readonly errorMessage: string;
  readonly groupId: string;
  readonly groupHoursInput: string;
  readonly groupSettingsBusy: boolean;
  readonly infoMessage: string;
  readonly feedbackTone: 'success' | 'error';
  readonly templateNotice: string;
  readonly largeText: boolean;
  readonly loadingMore: boolean;
  readonly mode: 'notifications' | 'settings';
  readonly myHoursInput: string;
  readonly myHoursMode: ReminderHoursMode;
  readonly mySettingsBusy: boolean;
  readonly nextCursor: string;
  readonly notifications: readonly NotificationCard[];
  readonly pageScrollStyle: string;
  readonly shellHeaderStyle: string;
  readonly showSubscriptionSettings: boolean;
  readonly state: NotificationState;
  readonly templateConfigured: boolean;
  readonly unreadCount: number;
  readonly unreadCountLabel: string;
  readonly viewportClass: string;
}

interface NotificationsPageInstance extends InfoMessageHost {
  _loadedOwnerToken?: string | undefined;
  _subscriptionTemplates?: WechatSubscriptionConfiguration | undefined;
  _wechatKinds?: WechatNotificationKinds | undefined;
  _wechatKindStatus: Partial<Record<WechatSubscriptionKind, string>>;
  _wechatEnabled?: boolean | undefined;
  _wechatKindGranted?: Set<WechatSubscriptionKind> | undefined;
  _wechatKindPreview?: WechatKindPreview | undefined;
  readonly data: NotificationsPageData;
  readonly properties: {
    readonly embedded: boolean;
    readonly groupId: string;
    readonly mode: 'notifications' | 'settings';
  };
  _actionsClient: P9InsightsActionsClient;
  _preferencesClient: NotificationPreferencesClient;
  _loadedGroupId: string;
  _nextCursor: string | undefined;
  _requestSerial: number;
  _feedbackGeneration?: number;
  _feedbackHidden?: boolean;
  setData(patch: Partial<NotificationsPageData>, callback?: () => void): void;
  triggerEvent?(name: string, detail?: unknown): void;
}

const actionsClient = createRuntimeP9InsightsActionsClient(
  getStoredWechatToken,
  getWechatRequestAuthentication(),
);
const preferencesClient = createRuntimeNotificationPreferencesClient(
  getStoredWechatToken,
  getWechatRequestAuthentication(),
);
const workbenchClient = createWorkbenchReadClient();

export function createNotificationsPanelControllerDefinition() {
  return {
    data: {
      wechatKindRows: createWechatKindRows(defaultWechatKinds, undefined),
      wechatKindBusy: '',
      actionBusyId: '',
      canManageGroupSettings: false,
      embedded: false,
      errorMessage: '',
      groupId: '',
      groupHoursInput: '',
      groupSettingsBusy: false,
      infoMessage: '',
      feedbackTone: 'success' as const,
      largeText: false,
      loadingMore: false,
      mode: 'notifications' as const,
      myHoursInput: '',
      myHoursMode: 'default' as ReminderHoursMode,
      mySettingsBusy: false,
      nextCursor: '',
      notifications: [],
      pageScrollStyle: 'height:calc(100% - 76px);',
      shellHeaderStyle: 'height:76px;min-height:76px;padding-top:24px;',
      showSubscriptionSettings: false,
      state: 'loading' as NotificationState,
      templateConfigured: false,
      templateNotice: '正在读取微信订阅配置…',
      unreadCount: 0,
      unreadCountLabel: '0 未读',
      viewportClass: '',
    } satisfies NotificationsPageData,
    properties: {
      embedded: { type: Boolean, value: false },
      groupId: { type: String, value: '' },
      mode: { type: String, value: 'notifications' },
    },
    _actionsClient: actionsClient,
    _preferencesClient: preferencesClient,
    _wechatKindStatus: {},
    _loadedGroupId: '',
    _nextCursor: undefined,
    _requestSerial: 0,
    observers: {
      groupId(this: NotificationsPageInstance): void {
        // 换群后旧的会话授权记忆不再适用。
        this._wechatKindGranted = new Set();
        startLoad(this);
      },
    },
    lifetimes: {
      attached(this: NotificationsPageInstance): void {
        this._feedbackHidden = false;
        recordMiniTelemetryBoundary(
          this.properties.mode === 'settings'
            ? 'notification-settings:controller-attached'
            : 'notifications:controller-attached',
        );
        const windowInfo = wx.getWindowInfo();
        const statusBarHeight = Math.max(0, windowInfo.statusBarHeight ?? 0);
        const headerHeight = statusBarHeight + 52;
        this.setData({
          pageScrollStyle: `height:calc(100% - ${headerHeight}px);`,
          shellHeaderStyle: `height:${headerHeight}px;min-height:${headerHeight}px;padding-top:${statusBarHeight}px;`,
          largeText:
            ((windowInfo as unknown as { readonly fontSizeSetting?: number }).fontSizeSetting ??
              16) >= 20,
          viewportClass: windowInfo.windowWidth <= 340 ? 'is-compact' : '',
        });
        startLoad(this);
      },
      detached(this: NotificationsPageInstance): void {
        suspendNotificationFeedback(this, false);
        initializeRuntimeState(this);
        invalidateNotificationRequests(this);
        this._loadedGroupId = '';
        this._nextCursor = undefined;
        this._wechatKinds = undefined;
        this._wechatKindStatus = {};
        this._wechatKindGranted = new Set();
        this._wechatKindPreview = undefined;
        this.setData({
          wechatKindBusy: '',
          wechatKindRows: createWechatKindRows(undefined, undefined),
        });
      },
    },
    pageLifetimes: {
      hide(this: NotificationsPageInstance): void {
        suspendNotificationFeedback(this);
        if (this.data.wechatKindBusy === '') this._wechatKindStatus = {};
      },
      show(this: NotificationsPageInstance): void {
        this._feedbackHidden = false;
        startLoad(this);
      },
    },
    methods: {
      handleBack(): void {
        wx.navigateBack({ delta: 1 });
      },
      handleRetry(this: NotificationsPageInstance): void {
        void (this.properties.mode === 'settings'
          ? loadPreferences(this)
          : loadNotifications(this));
      },
      handleLoadMore(this: NotificationsPageInstance): void {
        void loadMore(this);
      },
      handleMarkRead(this: NotificationsPageInstance, event: TapEvent): void {
        const id = event.currentTarget.dataset.id;
        if (id !== undefined) void markRead(this, id);
      },
      handleMarkAllRead(this: NotificationsPageInstance): void {
        void markAllRead(this);
      },
      handleGroupHoursInput(this: NotificationsPageInstance, event: ValueEvent): void {
        this.setData({ groupHoursInput: event.detail.value, errorMessage: '' });
      },
      handleMyHoursInput(this: NotificationsPageInstance, event: ValueEvent): void {
        this.setData({ myHoursInput: event.detail.value, errorMessage: '' });
      },
      handleReminderMode(this: NotificationsPageInstance, event: TapEvent): void {
        const mode = event.currentTarget.dataset.mode;
        if (mode === 'default' || mode === 'custom' || mode === 'off') {
          this.setData({ myHoursMode: mode, errorMessage: '' });
        }
      },
      handleSaveGroupSettings(this: NotificationsPageInstance): void {
        void saveGroupSettings(this);
      },
      handleSaveMyPreferences(this: NotificationsPageInstance): void {
        void saveMyPreferences(this);
      },
      handleWechatKindToggle(
        this: NotificationsPageInstance,
        event: {
          readonly currentTarget: { readonly dataset: { readonly kind?: string } };
          readonly detail: { readonly checked: boolean };
        },
      ): void {
        const kind = event.currentTarget.dataset.kind;
        if (!isWechatSubscriptionKind(kind)) return;
        void toggleWechatKind(this, kind, event.detail.checked);
      },
      handleWechatKindReauthorize(
        this: NotificationsPageInstance,
        event: { readonly currentTarget: { readonly dataset: { readonly kind?: string } } },
      ): void {
        const kind = event.currentTarget.dataset.kind;
        if (!isWechatSubscriptionKind(kind)) return;
        void reauthorizeWechatKind(this, kind);
      },
      handleOpenSubscriptionSettings(this: NotificationsPageInstance): void {
        if (!this.data.showSubscriptionSettings) return;
        const requestSerial = this._requestSerial;
        const groupId = this.data.groupId;
        const feedback = captureNotificationFeedback(this);
        const onFailure = () => {
          if (!isNotificationRequestCurrent(this, requestSerial, groupId)) return;
          showNotificationInfo(
            this,
            '微信设置暂时无法打开，请点击右上角菜单进入设置。',
            feedback,
            'error',
          );
        };
        try {
          (
            wx as unknown as {
              openSetting(options: { withSubscriptions: boolean; fail(): void }): void;
            }
          ).openSetting({ withSubscriptions: true, fail: onFailure });
        } catch {
          onFailure();
        }
      },
    },
  };
}

interface TapEvent {
  readonly currentTarget: { readonly dataset: Record<string, string | undefined> };
}

interface ValueEvent {
  readonly detail: { readonly value: string };
}

async function loadNotifications(page: NotificationsPageInstance): Promise<void> {
  initializeRuntimeState(page);
  const groupId = page.data.groupId;
  if (groupId.length === 0) {
    setMissingGroupError(page);
    return;
  }
  const requestSerial = page._requestSerial + 1;
  page._requestSerial = requestSerial;
  page._nextCursor = undefined;
  page._subscriptionTemplates = undefined;
  page.setData({
    ...emptyNotificationsDataPatch(),
    errorMessage: '',
    state: 'loading',
  });
  try {
    await requireClientCapability('insights');
    const result = await page._actionsClient.listNotifications({ groupId, pageSize: 30 });
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    page._nextCursor = result.nextCursor;
    const notifications = result.notifications.map(toNotificationCard);
    page.setData(
      {
        nextCursor: result.nextCursor ?? '',
        notifications,
        state: notifications.length === 0 ? 'empty' : 'ready',
        unreadCount: result.unreadCount,
        unreadCountLabel: `${result.unreadCount} 未读`,
      },
      () => emitUnreadChanged(page, requestSerial, groupId, result.unreadCount),
    );
  } catch (error) {
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    if (error instanceof ClientCapabilityDisabledError) {
      setNotificationsDisabled(page, error.message);
      return;
    }
    page.setData({
      errorMessage: toUserMessage(error, '通知暂时无法加载，请稍后重试。'),
      state: 'error',
    });
  }
}

function startLoad(page: NotificationsPageInstance): void {
  initializeRuntimeState(page);
  const groupId = page.properties.groupId;
  if (groupId.length === 0) {
    setMissingGroupError(page);
    return;
  }
  const ownerToken = getStoredWechatToken();
  if (groupId === page._loadedGroupId && ownerToken === page._loadedOwnerToken) return;
  page._loadedOwnerToken = ownerToken;
  page._loadedGroupId = groupId;
  invalidateNotificationRequests(page);
  page._nextCursor = undefined;
  page.setData({
    ...emptyNotificationsDataPatch(),
    embedded: page.properties.embedded,
    errorMessage: '',
    groupId,
    mode: page.properties.mode,
    state: 'loading',
  });
  void (page.properties.mode === 'settings' ? loadPreferences(page) : loadNotifications(page));
}

async function loadPreferences(page: NotificationsPageInstance): Promise<void> {
  initializeRuntimeState(page);
  const groupId = page.data.groupId;
  if (groupId.length === 0) {
    setMissingGroupError(page);
    return;
  }
  const requestSerial = page._requestSerial + 1;
  page._requestSerial = requestSerial;
  page._nextCursor = undefined;
  page._subscriptionTemplates = undefined;
  page.setData({
    ...emptyNotificationsDataPatch(),
    errorMessage: '',
    infoMessage: '',
    state: 'loading',
  });
  try {
    await requireClientCapability('externalMessages');
    const groups = await workbenchClient.listGroups();
    const group = groups.find((candidate) => candidate.id === groupId);
    if (group === undefined) throw new Error('当前群组信息缺失，请返回工作台后重试。');
    const canManageGroupSettings = canManageNotificationSettings(group);
    void loadWechatSubscriptionConfiguration()
      .then((templates) => {
        if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
        page._subscriptionTemplates = templates;
        page.setData({
          ...refreshWechatKindRows(page),
          templateConfigured: Object.values(templates).some(Boolean),
          templateNotice: '微信订阅模板尚未配置，请联系管理员。',
        });
      })
      .catch(() => {
        if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
        page._subscriptionTemplates = undefined;
        page.setData({
          ...refreshWechatKindRows(page),
          templateConfigured: false,
          templateNotice: '微信订阅配置读取失败，请刷新重试。其他提醒设置仍可使用。',
        });
      });
    const [preferences, groupSettings] = await Promise.all([
      page._preferencesClient.getMine(groupId),
      canManageGroupSettings
        ? page._preferencesClient.getGroup(groupId)
        : Promise.resolve(undefined),
    ]);
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    page._wechatKinds = preferences.wechatNotificationKinds;
    page._wechatEnabled = preferences.wechatNotificationsEnabled !== false;
    page.setData({
      canManageGroupSettings,
      groupHoursInput: formatReminderHours(groupSettings?.dutyReminderHours ?? null),
      myHoursInput: formatReminderHours(preferences.dutyReminderHours),
      myHoursMode: getReminderHoursMode(preferences.dutyReminderHours),
      state: 'ready',
      ...refreshWechatKindRows(page),
    });
  } catch (error) {
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    if (error instanceof ClientCapabilityDisabledError) {
      setNotificationsDisabled(page, error.message);
      return;
    }
    page.setData({
      errorMessage: toUserMessage(error, '通知设置暂时无法加载，请稍后重试。'),
      state: 'error',
    });
  }
}

async function saveGroupSettings(page: NotificationsPageInstance): Promise<void> {
  if (
    !page.data.canManageGroupSettings ||
    page.data.groupSettingsBusy ||
    page.data.state !== 'ready'
  ) {
    return;
  }
  initializeRuntimeState(page);
  const requestSerial = page._requestSerial;
  const groupId = page.data.groupId;
  const feedback = captureNotificationFeedback(page);
  page.setData({ errorMessage: '', groupSettingsBusy: true, infoMessage: '' });
  try {
    await requireClientCapability('externalMessages');
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    const dutyReminderHours = parseReminderHoursInput(page.data.groupHoursInput);
    const settings = await page._preferencesClient.updateGroup(groupId, {
      dutyReminderHours,
    });
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    page.setData({
      groupHoursInput: formatReminderHours(settings.dutyReminderHours),
    });
    showNotificationInfo(page, '群组提醒时间已保存。', feedback);
  } catch (error) {
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    if (error instanceof ClientCapabilityDisabledError) {
      setNotificationsDisabled(page, error.message);
      return;
    }
    showNotificationInfo(
      page,
      toUserMessage(error, '通知设置暂时无法保存，请稍后重试。'),
      feedback,
      'error',
    );
  } finally {
    if (isNotificationRequestCurrent(page, requestSerial, groupId)) {
      page.setData({ groupSettingsBusy: false });
    }
  }
}

async function saveMyPreferences(page: NotificationsPageInstance): Promise<void> {
  if (page.data.mySettingsBusy || page.data.state !== 'ready') return;
  initializeRuntimeState(page);
  const requestSerial = page._requestSerial;
  const groupId = page.data.groupId;
  const feedback = captureNotificationFeedback(page);
  page.setData({ errorMessage: '', infoMessage: '', mySettingsBusy: true });
  try {
    await requireClientCapability('externalMessages');
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    const dutyReminderHours = resolveReminderHours(page.data.myHoursMode, page.data.myHoursInput);
    const preferences = await page._preferencesClient.updateMine(groupId, {
      dutyReminderHours,
    });
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    page.setData({
      myHoursInput: formatReminderHours(preferences.dutyReminderHours),
      myHoursMode: getReminderHoursMode(preferences.dutyReminderHours),
    });
    showNotificationInfo(page, '个人提醒设置已保存。', feedback);
  } catch (error) {
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    if (error instanceof ClientCapabilityDisabledError) {
      setNotificationsDisabled(page, error.message);
      return;
    }
    showNotificationInfo(
      page,
      toUserMessage(error, '通知设置暂时无法保存，请稍后重试。'),
      feedback,
      'error',
    );
  } finally {
    if (isNotificationRequestCurrent(page, requestSerial, groupId)) {
      page.setData({ mySettingsBusy: false });
    }
  }
}

function initializeRuntimeState(page: NotificationsPageInstance): void {
  // WeChat drops undocumented private keys from Component config. Restore the
  // clients and request guards on the live instance before any async work.
  page._actionsClient = actionsClient;
  page._preferencesClient = preferencesClient;
  if (typeof page._loadedGroupId !== 'string') page._loadedGroupId = '';
  if (!Number.isFinite(page._requestSerial)) page._requestSerial = 0;
  if (typeof page._nextCursor !== 'string') page._nextCursor = undefined;
  if (!(page._wechatKindGranted instanceof Set)) page._wechatKindGranted = new Set();
  if (typeof page._wechatKindStatus !== 'object' || page._wechatKindStatus === null) {
    page._wechatKindStatus = {};
  }
}

function invalidateNotificationRequests(page: NotificationsPageInstance): void {
  page._requestSerial += 1;
  page._feedbackGeneration = (page._feedbackGeneration ?? 0) + 1;
  clearInfoMessageTimer(page);
}

function suspendNotificationFeedback(page: NotificationsPageInstance, clearView = true): void {
  page._feedbackHidden = true;
  page._feedbackGeneration = (page._feedbackGeneration ?? 0) + 1;
  clearInfoMessageTimer(page);
  if (clearView) page.setData({ infoMessage: '' });
}

function captureNotificationFeedback(page: NotificationsPageInstance): () => boolean {
  const generation = page._feedbackGeneration ?? 0;
  return () => !page._feedbackHidden && (page._feedbackGeneration ?? 0) === generation;
}

function showNotificationInfo(
  page: NotificationsPageInstance,
  message: string,
  isCurrent: () => boolean,
  tone: 'success' | 'error' = 'success',
): void {
  if (!isCurrent()) return;
  page.setData({ infoMessage: message, feedbackTone: tone });
  scheduleInfoMessageExpiry(page, message, isCurrent);
}

function isNotificationRequestCurrent(
  page: NotificationsPageInstance,
  requestSerial: number,
  groupId: string,
): boolean {
  return (
    requestSerial === page._requestSerial &&
    groupId === page.data.groupId &&
    page._loadedOwnerToken === getStoredWechatToken()
  );
}

function emptyNotificationsDataPatch(): Pick<
  NotificationsPageData,
  | 'templateConfigured'
  | 'wechatKindRows'
  | 'wechatKindBusy'
  | 'actionBusyId'
  | 'canManageGroupSettings'
  | 'groupHoursInput'
  | 'groupSettingsBusy'
  | 'infoMessage'
  | 'showSubscriptionSettings'
  | 'loadingMore'
  | 'myHoursInput'
  | 'myHoursMode'
  | 'mySettingsBusy'
  | 'nextCursor'
  | 'notifications'
  | 'unreadCount'
  | 'unreadCountLabel'
> {
  return {
    wechatKindRows: createWechatKindRows(undefined, undefined),
    wechatKindBusy: '',
    templateConfigured: false,
    actionBusyId: '',
    canManageGroupSettings: false,
    groupHoursInput: '',
    groupSettingsBusy: false,
    infoMessage: '',
    showSubscriptionSettings: false,
    loadingMore: false,
    myHoursInput: '',
    myHoursMode: 'default',
    mySettingsBusy: false,
    nextCursor: '',
    notifications: [],
    unreadCount: 0,
    unreadCountLabel: '0 未读',
  };
}

function setMissingGroupError(page: NotificationsPageInstance): void {
  invalidateNotificationRequests(page);
  page._loadedGroupId = '';
  page._nextCursor = undefined;
  page._subscriptionTemplates = undefined;
  page.setData({
    ...emptyNotificationsDataPatch(),
    errorMessage: '当前群组信息缺失，请返回工作台后重试。',
    groupId: '',
    mode: page.properties.mode,
    state: 'error',
  });
}

function setNotificationsDisabled(page: NotificationsPageInstance, message: string): void {
  invalidateNotificationRequests(page);
  page._nextCursor = undefined;
  page._subscriptionTemplates = undefined;
  page.setData({
    ...emptyNotificationsDataPatch(),
    errorMessage: message,
    state: 'disabled',
  });
}

function isWechatSubscriptionKind(value: unknown): value is WechatSubscriptionKind {
  return wechatSubscriptionKindValues.some((kind) => kind === value);
}

function describeSubscriptionStatus(status: WechatSubscriptionStatus | undefined): string {
  switch (status) {
    case 'accepted':
      return wechatSubscriptionStatusLabels.accepted;
    case 'blocked':
      return wechatSubscriptionStatusLabels.blocked;
    case 'filtered':
      return wechatSubscriptionStatusLabels.filtered;
    case 'rejected':
      return wechatSubscriptionStatusLabels.rejected;
    default:
      return '结果未确认';
  }
}

function refreshWechatKindRows(page: NotificationsPageInstance): {
  readonly wechatKindRows: readonly WechatKindRow[];
} {
  return {
    wechatKindRows: createWechatKindRows(
      page._wechatKinds,
      page._subscriptionTemplates,
      page._wechatKindStatus,
      page._wechatEnabled,
      page._wechatKindPreview,
    ),
  };
}

/** 其它四类保持当前可见状态（历史总开关关闭时统一归一为关闭）。 */
function resolveNextKind(
  candidate: WechatSubscriptionKind,
  toggled: WechatSubscriptionKind,
  checked: boolean,
  page: NotificationsPageInstance,
): boolean {
  if (candidate === toggled) return checked;
  return (
    (page._wechatEnabled ?? true) !== false && (page._wechatKinds?.[candidate] ?? true) !== false
  );
}

/**
 * 单个类型开关：先按点击结果即时绘制（乐观更新），再申请授权/保存偏好。
 * 同一页面会话里已授权过的类型不再重复弹窗，反复开关是瞬时的；需要新额度时可点状态文字重新授权。
 */
async function toggleWechatKind(
  page: NotificationsPageInstance,
  kind: WechatSubscriptionKind,
  checked: boolean,
): Promise<void> {
  if (page.data.wechatKindBusy !== '' || page.data.state !== 'ready') return;
  initializeRuntimeState(page);
  const requestSerial = page._requestSerial;
  const groupId = page.data.groupId;
  const ownerToken = getStoredWechatToken();
  const current = () =>
    isNotificationRequestCurrent(page, requestSerial, groupId) &&
    ownerToken === getStoredWechatToken();
  const feedback = captureNotificationFeedback(page);
  const record = captureSubscriptionDiagnosticRecorder();
  const templateId = page._subscriptionTemplates?.[kind] ?? undefined;
  const previousStatus = page._wechatKindStatus[kind];
  // 先上屏：开关立刻跟手，授权弹窗与保存都在后面完成。
  page._wechatKindPreview = { checked, kind };
  page._wechatKindStatus = {
    ...page._wechatKindStatus,
    [kind]: checked ? '正在申请授权…' : '正在保存…',
  };
  page.setData({
    errorMessage: '',
    infoMessage: '',
    showSubscriptionSettings: false,
    wechatKindBusy: kind,
    ...refreshWechatKindRows(page),
  });
  try {
    const capability = getClientCapabilitySnapshot();
    if (!capability.global || !capability.externalMessages) {
      throw new ClientCapabilityDisabledError('externalMessages');
    }
    if (!current()) return;
    if (checked) {
      if (templateId === undefined || templateId.length === 0) {
        if (!current()) return;
        clearWechatKindPreview(page, kind, previousStatus);
        showNotificationInfo(
          page,
          '微信订阅模板尚未配置，暂时无法开启该类提醒。',
          feedback,
          'error',
        );
        return;
      }
      // 本会话已授权过就不再重复弹窗；一次性额度用尽时用户可点状态文字重新授权。
      if (!page._wechatKindGranted?.has(kind)) {
        const grant = await requestWechatKindGrant(page, kind, templateId);
        if (!current()) return;
        if (grant.status !== 'accepted') {
          clearWechatKindPreview(page, kind, describeSubscriptionStatus(grant.status));
          page.setData({ showSubscriptionSettings: grant.status !== 'blocked' });
          showNotificationInfo(
            page,
            grant.status === 'blocked'
              ? '微信订阅已被系统封禁，本次订阅未完成。'
              : '本次未获订阅授权，请在微信设置中检查。',
            feedback,
            'error',
          );
          return;
        }
      }
    }
    record({ stage: 'preference', outcome: 'started' });
    // 完整下发 5 类偏好：把历史“总开关关闭”状态一次性归一，避免打开一类时连带唤醒其它类。
    const nextKinds: WechatNotificationKindsPatch = {
      business: resolveNextKind('business', kind, checked, page),
      dutyAdjustment: resolveNextKind('dutyAdjustment', kind, checked, page),
      dutyReminder: resolveNextKind('dutyReminder', kind, checked, page),
      leave: resolveNextKind('leave', kind, checked, page),
      swap: resolveNextKind('swap', kind, checked, page),
    };
    const preferences = await page._preferencesClient.updateMine(groupId, {
      wechatNotificationKinds: nextKinds,
      ...(checked ? { wechatNotificationsEnabled: true } : {}),
    });
    if (!current()) return;
    record({ stage: 'preference', outcome: 'saved' });
    page._wechatKinds = preferences.wechatNotificationKinds;
    page._wechatEnabled = preferences.wechatNotificationsEnabled !== false;
    page._wechatKindPreview = undefined;
    page._wechatKindStatus = {
      ...page._wechatKindStatus,
      [kind]: checked ? describeGrantedStatus(page, kind) : '已关闭',
    };
    page.setData({
      ...refreshWechatKindRows(page),
      wechatKindBusy: '',
    });
    showNotificationInfo(
      page,
      checked
        ? `已开启${subscriptionLabels[kind]}。`
        : `已关闭${subscriptionLabels[kind]}，服务端不再发送该类微信提醒。`,
      feedback,
    );
  } catch (error) {
    if (!current()) return;
    record({ stage: 'preference', outcome: 'failed' });
    if (error instanceof ClientCapabilityDisabledError) {
      setNotificationsDisabled(page, error.message);
      return;
    }
    clearWechatKindPreview(page, kind, previousStatus);
    page.setData({
      showSubscriptionSettings: error instanceof WechatSubscriptionError && error.code === 20004,
    });
    showNotificationInfo(
      page,
      toUserMessage(error, '通知设置暂时无法保存，请稍后重试。'),
      feedback,
      'error',
    );
  }
}

/** 清掉乐观预览与保存中状态；失败时用传入文案恢复该行说明。 */
function clearWechatKindPreview(
  page: NotificationsPageInstance,
  kind: WechatSubscriptionKind,
  statusLabel: string | undefined,
): void {
  page._wechatKindPreview = undefined;
  const nextStatus = { ...page._wechatKindStatus };
  if (statusLabel === undefined) delete nextStatus[kind];
  else nextStatus[kind] = statusLabel;
  page._wechatKindStatus = nextStatus;
  page.setData({ ...refreshWechatKindRows(page), wechatKindBusy: '' });
}

/** 申请某一类的一次订阅：成功记入本会话，供后续瞬时开关复用。 */
async function requestWechatKindGrant(
  page: NotificationsPageInstance,
  kind: WechatSubscriptionKind,
  templateId: string,
): Promise<WechatSubscriptionGrant> {
  const grants = await requestWechatSubscriptions([templateId]);
  const grant = grants.find((item) => item.templateId === templateId) ?? grants[0];
  const resolved: WechatSubscriptionGrant = grant ?? {
    granted: false,
    status: 'unknown',
    templateId,
  };
  if (resolved.status === 'accepted') {
    initializeRuntimeState(page);
    page._wechatKindGranted?.add(kind);
  }
  return resolved;
}

/** 已授权的行说明：明确点它可重新申请一次性额度。 */
function describeGrantedStatus(
  page: NotificationsPageInstance,
  kind: WechatSubscriptionKind,
): string {
  return page._wechatKindGranted?.has(kind) ? '本次已授权 · 点此重新授权' : '已开启';
}

/** 点状态文字强制重新申请一次订阅额度（不改变该类的开关状态）。 */
async function reauthorizeWechatKind(
  page: NotificationsPageInstance,
  kind: WechatSubscriptionKind,
): Promise<void> {
  if (page.data.wechatKindBusy !== '' || page.data.state !== 'ready') return;
  initializeRuntimeState(page);
  const templateId = page._subscriptionTemplates?.[kind] ?? undefined;
  if (templateId === undefined || templateId.length === 0) {
    showNotificationInfo(
      page,
      '微信订阅模板尚未配置，暂时无法授权该类提醒。',
      captureNotificationFeedback(page),
      'error',
    );
    return;
  }
  const requestSerial = page._requestSerial;
  const groupId = page.data.groupId;
  const ownerToken = getStoredWechatToken();
  const current = () =>
    isNotificationRequestCurrent(page, requestSerial, groupId) &&
    ownerToken === getStoredWechatToken();
  const feedback = captureNotificationFeedback(page);
  const previousStatus = page._wechatKindStatus[kind];
  page._wechatKindStatus = { ...page._wechatKindStatus, [kind]: '正在申请授权…' };
  page.setData({
    errorMessage: '',
    infoMessage: '',
    showSubscriptionSettings: false,
    wechatKindBusy: kind,
    ...refreshWechatKindRows(page),
  });
  try {
    const capability = getClientCapabilitySnapshot();
    if (!capability.global || !capability.externalMessages) {
      throw new ClientCapabilityDisabledError('externalMessages');
    }
    if (!current()) return;
    const grant = await requestWechatKindGrant(page, kind, templateId);
    if (!current()) return;
    page._wechatKindStatus = {
      ...page._wechatKindStatus,
      [kind]:
        grant.status === 'accepted'
          ? '本次已授权 · 点此重新授权'
          : (previousStatus ?? describeSubscriptionStatus(grant.status)),
    };
    page.setData({
      ...refreshWechatKindRows(page),
      showSubscriptionSettings: grant.status !== 'blocked',
      wechatKindBusy: '',
    });
    showNotificationInfo(
      page,
      grant.status === 'accepted'
        ? `已重新授权${subscriptionLabels[kind]}，之后可再发送一条提醒。`
        : grant.status === 'blocked'
          ? '微信订阅已被系统封禁，本次订阅未完成。'
          : '本次未获订阅授权，请在微信设置中检查。',
      feedback,
      grant.status === 'accepted' ? 'success' : 'error',
    );
  } catch (error) {
    if (!current()) return;
    if (error instanceof ClientCapabilityDisabledError) {
      setNotificationsDisabled(page, error.message);
      return;
    }
    page._wechatKindStatus = {
      ...page._wechatKindStatus,
      [kind]: previousStatus ?? describeSubscriptionStatus('unknown'),
    };
    page.setData({
      ...refreshWechatKindRows(page),
      showSubscriptionSettings: error instanceof WechatSubscriptionError && error.code === 20004,
      wechatKindBusy: '',
    });
    showNotificationInfo(
      page,
      toUserMessage(error, '重新授权暂时失败，请稍后重试。'),
      feedback,
      'error',
    );
  }
}

async function loadMore(page: NotificationsPageInstance, resume = false): Promise<void> {
  initializeRuntimeState(page);
  const cursor = page._nextCursor;
  const groupId = page.data.groupId;
  if (cursor === undefined || (page.data.loadingMore && !resume) || groupId.length === 0) return;
  // While a read receipt is being saved, keep one pending request for the
  // same cursor. A page fetched before that write may have stale unread rows.
  if (page.data.actionBusyId !== '') {
    page.setData({ loadingMore: true });
    return;
  }
  const requestSerial = page._requestSerial;
  if (!resume) page.setData({ loadingMore: true, errorMessage: '' });
  try {
    await requireClientCapability('insights');
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    const result = await page._actionsClient.listNotifications({
      groupId,
      cursor,
      pageSize: 30,
    });
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    page._nextCursor = result.nextCursor;
    const notifications = [
      ...page.data.notifications,
      ...result.notifications.map(toNotificationCard),
    ];
    page.setData(
      {
        loadingMore: false,
        nextCursor: result.nextCursor ?? '',
        notifications,
        unreadCount: result.unreadCount,
        unreadCountLabel: `${result.unreadCount} 未读`,
      },
      () => emitUnreadChanged(page, requestSerial, groupId, result.unreadCount),
    );
  } catch (error) {
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    if (error instanceof ClientCapabilityDisabledError) {
      setNotificationsDisabled(page, error.message);
      return;
    }
    page.setData({
      errorMessage: toUserMessage(error, '更多通知暂时无法加载，请重试。'),
      loadingMore: false,
    });
  }
}

async function markRead(page: NotificationsPageInstance, id: string): Promise<void> {
  if (page.data.actionBusyId.length > 0) return;
  initializeRuntimeState(page);
  const requestSerial = ++page._requestSerial;
  const groupId = page.data.groupId;
  page.setData({ actionBusyId: id, errorMessage: '' });
  try {
    await requireClientCapability('insights');
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    await page._actionsClient.markNotificationRead(id);
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    const wasUnread = page.data.notifications.some((item) => item.id === id && !item.isRead);
    const unreadCount = wasUnread ? Math.max(0, page.data.unreadCount - 1) : page.data.unreadCount;
    page.setData(
      {
        actionBusyId: '',
        notifications: page.data.notifications.map((item) =>
          item.id === id ? { ...item, isRead: true } : item,
        ),
        unreadCount,
        unreadCountLabel: `${unreadCount} 未读`,
      },
      () => emitUnreadChanged(page, requestSerial, groupId, unreadCount),
    );
  } catch (error) {
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    if (error instanceof ClientCapabilityDisabledError) {
      setNotificationsDisabled(page, error.message);
      return;
    }
    page.setData({
      actionBusyId: '',
      errorMessage: toUserMessage(error, '通知状态暂时无法更新，请重试。'),
    });
  } finally {
    if (page.data.loadingMore && isNotificationRequestCurrent(page, requestSerial, groupId))
      void loadMore(page, true);
  }
}

async function markAllRead(page: NotificationsPageInstance): Promise<void> {
  if (page.data.actionBusyId.length > 0) return;
  initializeRuntimeState(page);
  const requestSerial = ++page._requestSerial;
  const groupId = page.data.groupId;
  page.setData({ actionBusyId: 'all', errorMessage: '' });
  try {
    await requireClientCapability('insights');
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    await page._actionsClient.markAllNotificationsRead(groupId);
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    page.setData(
      {
        actionBusyId: '',
        notifications: page.data.notifications.map((item) => ({ ...item, isRead: true })),
        unreadCount: 0,
        unreadCountLabel: '0 未读',
      },
      () => emitUnreadChanged(page, requestSerial, groupId, 0),
    );
  } catch (error) {
    if (!isNotificationRequestCurrent(page, requestSerial, groupId)) return;
    if (error instanceof ClientCapabilityDisabledError) {
      setNotificationsDisabled(page, error.message);
      return;
    }
    page.setData({
      actionBusyId: '',
      errorMessage: toUserMessage(error, '通知状态暂时无法更新，请重试。'),
    });
  } finally {
    if (page.data.loadingMore && isNotificationRequestCurrent(page, requestSerial, groupId))
      void loadMore(page, true);
  }
}

function toNotificationCard(notification: NotificationRecord): NotificationCard {
  return {
    body: notification.body,
    createdAtLabel: formatNotificationTime(notification.createdAt, new Date()),
    id: notification.id,
    isRead: notification.isRead,
    title: notification.title,
    typeLabel: getNotificationLabel(notification.notificationType),
    typeTone: getNotificationTone(notification.notificationType),
  };
}

function emitUnreadChanged(
  page: NotificationsPageInstance,
  requestSerial: number,
  groupId: string,
  unreadCount: number,
): void {
  if (
    !isNotificationRequestCurrent(page, requestSerial, groupId) ||
    page.data.unreadCount !== unreadCount
  )
    return;
  page.triggerEvent?.('unreadchanged', { unreadCount });
}

function toUserMessage(error: unknown, fallback: string): string {
  if (error instanceof ClientCoreError && error.message.length > 0) return error.message;
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}
