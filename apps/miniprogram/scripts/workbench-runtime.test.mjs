import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { calendarApiGoldenResponse, holidayApiGoldenResponse } from '@schedule/client-core/testing';
import { getCurrentBusinessDate } from '@schedule/presentation-core';
import { enableTestClientCapabilities } from './test-client-capabilities.mjs';

const DAY = 24 * 60 * 60 * 1000;
// China midnight has crossed month, but the duty day changes at 08:00.
const TEST_NOW = new Date('2026-09-30T16:15:00.000Z');
const activeMonth = getCurrentBusinessDate().slice(0, 7);
let livePages = [];

describe('P6-A workbench runtime coordination', () => {
  let definition;

  beforeEach(() => {
    livePages = [];
    vi.resetModules();
    vi.stubGlobal('Page', (value) => {
      definition = value;
    });
    vi.stubGlobal('__MINIPROGRAM_API_BASE_URL__', 'https://example.test/api');
    vi.stubGlobal('__MINIPROGRAM_BUILD_COMMIT__', 'test');
    vi.stubGlobal('__MINIPROGRAM_BUILD_PROFILE__', 'production');
    vi.stubGlobal('__MINIPROGRAM_BUILD_VERSION__', 'test');
  });

  afterEach(async () => {
    // Invalidate pending reads before replacing the global wx transport for the next case.
    for (const instance of livePages) instance.onHide?.call(instance);
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows and opens both platform tools after checking the signed-in member authorization', async () => {
    const pending = [];
    const navigateTo = vi.fn();
    const runtime = createWx(createStorage(), (options) => {
      if (!options.url.endsWith('/platform/me')) throw new Error('Unexpected request');
      pending.push(options);
    });
    vi.stubGlobal('wx', { ...runtime, navigateTo });
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);
    instance.setData({ groups: [groupSummary()], currentGroupId: groupSummary().id });

    definition.handleMoreNav.call(instance);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(instance.data.toolAccess.platformAccounts).toBe(false);
    pending[0].success({ data: { isPlatformAdmin: true }, statusCode: 200 });
    await vi.waitFor(() => expect(instance.data.toolAccess.platformAccounts).toBe(true));
    expect(instance.data.toolAccess).toMatchObject({
      externalDuty: true,
      manualSchedule: false,
      qrVisitor: false,
    });
    definition.handleOpenPlatformAccounts.call(instance);
    definition.handleOpenExternalDuty.call(instance);
    expect(navigateTo.mock.calls.map(([options]) => options.url)).toEqual([
      '/subpackages/organization/pages/platform-accounts/index?groupId=group-1',
      '/subpackages/insights/pages/external-duty/index?groupId=group-1',
    ]);

    definition.handleMoreNav.call(instance);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    expect(instance.data.toolAccess).toMatchObject({
      platformAccounts: false,
      externalDuty: false,
    });
    definition.handleMoreNav.call(instance);
    await vi.waitFor(() => expect(pending).toHaveLength(3));
    pending[1].success({ data: { isPlatformAdmin: true }, statusCode: 200 });
    pending[2].success({ data: { isPlatformAdmin: false }, statusCode: 200 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(instance.data.toolAccess).toMatchObject({
      platformAccounts: false,
      externalDuty: false,
    });
  });

  it('loads platform status once when the signed-in member opens More before groups finish loading', async () => {
    let groupsRequest;
    const checked = vi.fn();
    vi.stubGlobal(
      'wx',
      createWx(createStorage(), (options) => {
        if (options.url.endsWith('/groups')) groupsRequest = options;
        else if (options.url.endsWith('/platform/me')) {
          checked();
          options.success({ data: { isPlatformAdmin: true }, statusCode: 200 });
        } else options.fail({ errMsg: 'request:fail' });
      }),
    );
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);
    definition.onLoad.call(instance);
    definition.handleMoreNav.call(instance);
    await vi.waitFor(() => expect(groupsRequest).toBeDefined());
    expect(checked).not.toHaveBeenCalled();
    groupsRequest.success({ data: [groupSummary()], statusCode: 200 });
    await vi.waitFor(() => expect(instance.data.toolAccess.platformAccounts).toBe(true));
    expect(instance.data.toolAccess.externalDuty).toBe(true);
    expect(checked).toHaveBeenCalledTimes(1);
  });

  it.each(['month', 'week', 'list'])(
    'locates the current duty day after a long-lived %s page crosses handover',
    async (viewMode) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-09-07T23:59:59.000Z'));
      vi.stubGlobal('wx', createWx(createStorage(), vi.fn()));
      await import('../src/pages/workbench/index.ts');
      const instance = createPageInstance(definition);
      instance.data.viewMode = viewMode;
      vi.setSystemTime(new Date('2026-10-01T00:00:00.000Z'));
      definition.handleLocateToday.call(instance);
      expect(instance.data.selectedDate).toBe('2026-10-01');
      expect(instance.data.businessMonth).toBe('2026-10');
    },
  );

  it('locates today without nudging the page content in month and week views', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-07T23:59:59.000Z'));
    vi.stubGlobal('wx', createWx(createStorage(), vi.fn()));
    await import('../src/pages/workbench/index.ts');
    vi.setSystemTime(new Date('2026-10-01T00:00:00.000Z'));
    for (const viewMode of ['month', 'week']) {
      const instance = createPageInstance(definition);
      instance.data.viewMode = viewMode;
      instance.data.businessMonth = '2026-09';
      instance.data.weekStart = '2026-09-21';
      instance.data.scrollTarget = '';
      definition.handleLocateToday.call(instance);
      // The locate button sits inside the calendar card, so the calendar is
      // already visible: scrolling the page only pulled the content up by its
      // top padding on the Skyline renderer.
      expect(instance.pendingScrollTarget).toBeUndefined();
      expect(instance.data.scrollTarget).toBe('');
    }
  });

  it('still reveals today inside the list view when locating across handover', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-07T23:59:59.000Z'));
    vi.stubGlobal('wx', createWx(createStorage(), vi.fn()));
    await import('../src/pages/workbench/index.ts');
    vi.setSystemTime(new Date('2026-10-01T00:00:00.000Z'));
    const instance = createPageInstance(definition);
    instance.data.viewMode = 'list';
    instance.data.businessMonth = '2026-09';
    definition.handleLocateToday.call(instance);
    // The list keeps its own row reveal; only the page-content scroll is gone.
    expect(instance.data.listScrollTarget).toBe('list-day-2026-10-01');
    expect(instance.data.scrollTarget).toBe('');
  });

  it('defaults each single-member shift open and preserves manual collapse on reselection', async () => {
    vi.stubGlobal('wx', createWx(createStorage(), vi.fn()));
    await import('../src/pages/workbench/index.ts');
    const instance = createPageInstance(definition);
    const source = calendarApiGoldenResponse.assignments[0];
    instance.calendar = {
      ...calendarApiGoldenResponse,
      assignments: [
        {
          ...source,
          id: 'day-row',
          businessDate: '2026-09-07',
          shiftTypeId: 'day',
          actualMembershipId: 'member-a',
        },
        {
          ...source,
          id: 'night-row',
          businessDate: '2026-09-07',
          shiftTypeId: 'night',
          actualMembershipId: 'member-a',
        },
      ],
    };
    instance.holidays = holidayApiGoldenResponse;
    instance.data.currentGroupId = 'group-1';
    const event = { currentTarget: { dataset: { businessDate: '2026-09-07' } } };
    definition.handleWeekDaySelect.call(instance, event);
    expect(instance.data.detailExpansion.expanded).toEqual({ 'day-row': true, 'night-row': true });
    definition.handleDetailPhoneToggle.call(instance, {
      currentTarget: { dataset: { key: 'day-row' } },
    });
    definition.handleWeekDaySelect.call(instance, event);
    expect(instance.data.detailExpansion.expanded).toEqual({ 'day-row': false, 'night-row': true });
  });

  it('uses the shared circular pager for consecutive week shifts', async () => {
    vi.stubGlobal('wx', createWx(createStorage(), vi.fn()));
    await import('../src/pages/workbench/index.ts');
    const instance = createPageInstance(definition);
    instance.calendar = calendarApiGoldenResponse;
    instance.holidays = holidayApiGoldenResponse;
    Object.assign(instance.data, {
      currentGroupId: 'group-1',
      currentGroupName: '急诊科',
      viewMode: 'week',
      weekStart: '2026-09-07',
      selectedDate: '2026-09-07',
      businessMonth: '2026-09',
    });

    const next = { currentTarget: { dataset: { delta: '1' } } };
    definition.handleWeekChange.call(instance, next);
    expect(instance.data.weekSwiperCurrent).toBe(2);
    definition.handleWeekSwiperChange.call(instance, { detail: { current: 2 } });
    definition.handleWeekSwiperFinish.call(instance, { detail: { current: 2 } });
    expect(instance.data.weekStart).toBe('2026-09-14');
    expect(instance.data.weekSwiperCurrent).toBe(2);

    definition.handleWeekChange.call(instance, next);
    expect(instance.data.weekSwiperCurrent).toBe(0);
    definition.handleWeekSwiperChange.call(instance, { detail: { current: 0 } });
    definition.handleWeekSwiperFinish.call(instance, { detail: { current: 0 } });
    expect(instance.data.weekStart).toBe('2026-09-21');
    expect(instance.data.weekSwiperCurrent).toBe(0);

    definition.handleWeekSwiperChange.call(instance, { detail: { current: 2 } });
    definition.handleWeekSwiperFinish.call(instance, { detail: { current: 2 } });
    expect(instance.data.weekStart).toBe('2026-09-14');
    expect(instance.data.weekSwiperCurrent).toBe(2);
    definition.handleWeekSwiperFinish.call(instance, { detail: { current: 2 } });
    expect(instance.data.weekStart).toBe('2026-09-14');
  });

  it('uses the same circular week pager on unaffected runtimes without changing motion duration', async () => {
    vi.stubGlobal('wx', createWx(createStorage(), vi.fn()));
    await import('../src/pages/workbench/index.ts');
    const instance = createPageInstance(definition);
    instance.calendar = calendarApiGoldenResponse;
    instance.holidays = holidayApiGoldenResponse;
    Object.assign(instance.data, {
      currentGroupId: 'group-1',
      currentGroupName: '急诊科',
      skyline3172UiCompatibility: false,
      viewMode: 'week',
      weekStart: '2026-09-07',
      selectedDate: '2026-09-07',
      businessMonth: '2026-09',
    });

    definition.handleWeekChange.call(instance, {
      currentTarget: { dataset: { delta: '1' } },
    });
    expect(instance.data.weekSwiperCurrent).toBe(2);
    expect(instance.data.periodSwiperDuration).toBe(260);
    definition.handleWeekSwiperChange.call(instance, { detail: { current: 2 } });
    definition.handleWeekSwiperFinish.call(instance, { detail: { current: 2 } });
    expect(instance.data.weekStart).toBe('2026-09-14');
    expect(instance.data.weekSwiperCurrent).toBe(2);
    expect(instance.data.periodSwiperDuration).toBe(260);
  });

  it('discards an old account calendar response before committing any group state', async () => {
    const storage = createStorage();
    let pendingGroups;
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups')) pendingGroups = options;
      else options.success({ data: holidayApiGoldenResponse, statusCode: 200 });
    });
    vi.stubGlobal('wx', createWx(storage, request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);
    definition.onLoad.call(instance);
    await vi.waitFor(() => expect(pendingGroups).toBeDefined());
    const oldSession = storage.get('schedule.wechat.session');
    storage.set('schedule.wechat.session', {
      ...oldSession,
      profile: { ...oldSession.profile, id: 'account-b' },
    });
    pendingGroups.success({ data: [groupSummary()], statusCode: 200 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(instance.data.currentGroupId).toBe('');
    expect(storage.has('schedule.wechat.workbench.groups.v2:account-b')).toBe(false);
    expect(instance.data.detailExpansion.expanded).toEqual({});
  });

  it('switches primary destinations in place and pushes secondary tools onto the Page stack', async () => {
    const storage = createStorage();
    const navigateTo = vi.fn();
    const runtime = createWx(storage, vi.fn(), true);
    runtime.navigateTo = navigateTo;
    runtime.showToast = vi.fn();
    vi.stubGlobal('wx', runtime);
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);
    Object.assign(instance.data, {
      canManageScheduleTools: true,
      canOpenGroupSettings: true,
      currentGroupId: 'group-1',
      groups: [groupSummary()],
      toolAccess: {
        ...instance.data.toolAccess,
        groupSettings: true,
        leave: true,
      },
      workflowPanelsMounted: true,
      workflowsEnabled: true,
    });

    definition.handleDirectoryNav.call(instance);
    expect(instance.data.activeWorkspace).toBe('directory');
    expect(instance.data.activeWorkspaceIndex).toBe(1);
    expect(instance.data.workspaceMounted.directory).toBe(true);
    expect(instance.data).not.toHaveProperty('directoryMounted');
    definition.handleProfileNav.call(instance);
    expect(instance.data.activeWorkspace).toBe('profile');
    expect(instance.data.activeWorkspaceIndex).toBe(3);
    expect(instance.data.workspaceMounted.profile).toBe(true);
    expect(instance.data).not.toHaveProperty('profileMounted');
    definition.handleSwapNav.call(instance);
    expect(definition).not.toHaveProperty('handleWorkspaceSwiperChange');
    expect(definition).not.toHaveProperty('shouldPrimaryWorkspaceRespond');
    expect(instance.data.activeWorkspace).toBe('swap');
    expect(instance.data.activeWorkspaceIndex).toBe(2);
    definition.handleDirectoryPanelReady.call(instance);
    definition.handleProfilePanelReady.call(instance);
    expect(instance.data).toMatchObject({
      directoryPanelReady: true,
      profilePanelReady: true,
    });
    definition.handleMoreNav.call(instance);
    expect(instance.data.activeWorkspace).toBe('more');
    expect(definition).not.toHaveProperty('handleOpenTestCenter');
    expect(instance.data).not.toHaveProperty('testCenterEnabled');

    definition.handleOpenGroupSettings.call(instance);
    expect(navigateTo).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: '/subpackages/organization/pages/group-settings/index?groupId=group-1',
      }),
    );
    expect(instance.data.activeWorkspace).toBe('more');

    definition.handleOpenLeave.call(instance);
    await vi.waitFor(() =>
      expect(navigateTo).toHaveBeenLastCalledWith(
        expect.objectContaining({
          url: '/subpackages/workflows/pages/leave/index?groupId=group-1',
        }),
      ),
    );
    expect(instance.data.activeWorkspace).toBe('more');
  });

  it('continues serial preload after an early-clicked workspace is already ready', async () => {
    const storage = createStorage();
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups')) {
        options.success({ data: [groupSummary()], statusCode: 200 });
        return;
      }
      const month = readBusinessMonth(options.url);
      options.success({
        data: month === undefined ? holidayApiGoldenResponse : calendar(month),
        statusCode: 200,
      });
    });
    vi.stubGlobal('wx', createWx(storage, request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);

    definition.onLoad.call(instance);
    definition.onShow.call(instance);
    definition.handleDirectoryNav.call(instance);
    definition.handleDirectoryPanelReady.call(instance);
    await vi.waitFor(() => expect(instance.data.state).toBe('ready'));

    expect(instance.data.workspaceReady).toMatchObject({ calendar: true, directory: true });
    expect(instance.data.workspacePreloadQueue).toEqual(['profile', 'swap']);
    expect(instance.data.workspaceMounted).toMatchObject({
      directory: true,
      profile: true,
      swap: false,
    });

    definition.handleProfilePanelReady.call(instance);
    expect(instance.data.workspacePreloadQueue).toEqual(['swap']);
    expect(instance.data.workspaceMounted.swap).toBe(true);
    definition.handleWorkspaceRequest.call(instance, {
      currentTarget: { dataset: { workspace: 'profile' } },
    });
    expect(instance.data.workspaceRequestCounts.profile).toBe(1);
    definition.handleWorkspaceReady.call(instance, {
      currentTarget: { dataset: { workspace: 'swap' } },
    });
    expect(instance.data.workspacePreloadQueue).toEqual([]);
    expect(instance.data.workspaceReady).toMatchObject({
      calendar: true,
      directory: true,
      more: true,
      profile: true,
      swap: true,
    });
    definition.handleWorkspaceReady.call(instance, {
      currentTarget: { dataset: { workspace: 'swap' } },
    });
    expect(instance.data.workspaceAttachedCounts.swap).toBe(2);
    expect(instance.data.workspaceReadyEventCounts.swap).toBe(2);
  });

  it('invalidates old reads synchronously and clears all private surfaces on guest selection', async () => {
    const storage = createStorage();
    vi.stubGlobal('wx', createWx(storage, vi.fn()));
    await import('../src/pages/workbench/index.ts');
    const instance = createPageInstance(definition);
    instance.calendar = calendar(activeMonth);
    instance.holidays = holidayApiGoldenResponse;
    instance.monthResources.set(activeMonth, {
      calendar: instance.calendar,
      holidays: instance.holidays,
      offline: false,
    });
    Object.assign(instance.data, {
      groups: [
        groupSummary(),
        { ...groupSummary(), id: 'guest-group', role: 'guest', isDeveloperAdmin: true },
      ],
      currentGroupId: 'group-1',
      activeWorkspace: 'directory',
      activeWorkspaceIndex: 1,
      state: 'ready',
      selectedDetails: [{ phoneOptions: ['private'] }],
      monthPanels: [{}],
      filterOpen: true,
      filterMemberOptions: [{ label: 'private' }],
      notificationSheetOpen: true,
      workspacePreloadQueue: ['directory', 'swap'],
    });
    const serial = instance.requestSerial;
    definition.handleGroupSelect.call(instance, {
      currentTarget: { dataset: { groupId: 'guest-group' } },
    });
    expect(instance.requestSerial).toBeGreaterThan(serial);
    expect(instance.data).toMatchObject({
      state: 'loading',
      selectedDetails: [],
      monthPanels: [],
      filterOpen: false,
      filterMemberOptions: [],
      notificationSheetOpen: false,
      activeWorkspace: 'calendar',
      toolAccess: {
        groupSettings: false,
        leave: false,
        notifications: false,
        manualSchedule: false,
      },
    });
    expect(instance.monthResources.size).toBe(0);
    definition.onHide.call(instance);
  });

  it('reauthorizes a same-group role downgrade with guest contacts and no member cache', async () => {
    const storage = createStorage();
    let role = 'member';
    let guestOffline = false;
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups'))
        return options.success({ data: [{ ...groupSummary(), role }], statusCode: 200 });
      const month = readBusinessMonth(options.url);
      if (!month)
        return options.success({
          data: options.url.includes('unread') ? { unreadCount: 0 } : holidayApiGoldenResponse,
          statusCode: 200,
        });
      if (role === 'guest' && !options.url.includes('/guest-calendar?'))
        return options.success({
          data: { error: { code: 'FORBIDDEN', message: 'guest', requestId: 'forbidden' } },
          statusCode: 403,
        });
      if (guestOffline) return options.fail({ errMsg: 'offline' });
      const payload = calendar(month);
      payload.members[0].shortPhone = '1234';
      payload.members[0].mobilePhone = '13800000000';
      options.success({
        data: role === 'guest' ? { calendar: payload, groupName: '访客群' } : payload,
        statusCode: 200,
      });
    });
    vi.stubGlobal('wx', createWx(storage, request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);
    definition.onLoad.call(instance);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
    role = 'guest';
    definition.onHide.call(instance);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(instance.data.currentGroupRoleKind).toBe('guest'));
    await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
    expect(instance.calendar.members[0].mobilePhone).toBe('13800000000');
    expect(
      [...storage.keys()].filter((key) => key.startsWith('schedule.wechat.workbench.cache.v2:')),
    ).toEqual([]);
    const memberRequestCount = request.mock.calls.filter(([o]) =>
      o.url.includes('/calendar?'),
    ).length;
    guestOffline = true;
    definition.onHide.call(instance);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(instance.data.state).toBe('error'));
    expect(instance.data.selectedDetails).toEqual([]);
    expect(instance.calendar).toBeUndefined();
    expect(request.mock.calls.filter(([o]) => o.url.includes('/calendar?'))).toHaveLength(
      memberRequestCount,
    );
    definition.onUnload.call(instance);
  });

  it.each([200, 403])(
    'discards a late guest response after a rapid member return (%s)',
    async (status) => {
      const storage = createStorage();
      const pendingGuest = [];
      const pendingGuestSettings = [];
      const guestGroupId = '00000000-0000-4000-8000-000000000002';
      const groups = [groupSummary(), { ...groupSummary(), id: guestGroupId, role: 'guest' }];
      const request = vi.fn((options) => {
        if (options.url.endsWith('/groups'))
          return options.success({ statusCode: 200, data: groups });
        if (options.url.includes('/guest-calendar?')) {
          pendingGuest.push(options);
          return;
        }
        if (options.url.includes('/guest-calendar/display-settings')) {
          pendingGuestSettings.push(options);
          return;
        }
        if (options.url.includes(`/${guestGroupId}/calendar?`))
          return options.success({
            statusCode: 403,
            data: { error: { code: 'FORBIDDEN', message: 'guest', requestId: 'denied' } },
          });
        const month = readBusinessMonth(options.url);
        options.success({
          statusCode: 200,
          data: month
            ? calendar(month)
            : options.url.includes('unread')
              ? { unreadCount: 0 }
              : holidayApiGoldenResponse,
        });
      });
      vi.stubGlobal('wx', createWx(storage, request));
      await import('../src/pages/workbench/index.ts');
      await enableTestClientCapabilities();
      const instance = createPageInstance(definition);
      definition.onLoad.call(instance);
      definition.onShow.call(instance);
      await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
      definition.handleGroupSelect.call(instance, {
        currentTarget: { dataset: { groupId: guestGroupId } },
      });
      await vi.waitFor(() => expect(pendingGuest.length).toBe(1));
      await vi.waitFor(() => expect(pendingGuestSettings.length).toBe(1));
      const guestReads = request.mock.calls.filter(([o]) => o.url.includes(guestGroupId));
      expect(
        guestReads.every(
          ([o]) =>
            o.url.includes('/guest-calendar?') ||
            o.url.endsWith('/guest-calendar/display-settings?includeView=true'),
        ),
      ).toBe(true);
      definition.handleGroupSelect.call(instance, {
        currentTarget: { dataset: { groupId: 'group-1' } },
      });
      await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
      const before = structuredClone(instance.data);
      const saved = structuredClone([...storage]);
      pendingGuest[0].success({
        statusCode: status,
        data:
          status === 200
            ? { calendar: { ...calendar(activeMonth), groupId: guestGroupId }, groupName: 'late' }
            : { error: { code: 'FORBIDDEN', message: 'revoked', requestId: 'late' } },
      });
      pendingGuestSettings[0].success({
        statusCode: status,
        data:
          status === 200
            ? {
                groupId: guestGroupId,
                groupDefaultMonthShiftTypeId: null,
                groupDefaultView: 'list',
              }
            : { error: { code: 'FORBIDDEN', message: 'revoked', requestId: 'late' } },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(instance.data.currentGroupId).toBe('group-1');
      expect(instance.calendar.groupId).toBe('group-1');
      expect(instance.data.selectedDetails).toEqual(before.selectedDetails);
      expect([...storage]).toEqual(saved);
      definition.onUnload.call(instance);
    },
  );

  it('skips unauthorized heavy panels without blocking Profile preload', async () => {
    const storage = createStorage();
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups')) {
        options.success({
          data: [{ ...groupSummary(), role: 'guest' }],
          statusCode: 200,
        });
        return;
      }
      const month = readBusinessMonth(options.url);
      options.success({
        data:
          month === undefined
            ? holidayApiGoldenResponse
            : options.url.includes('/guest-calendar?')
              ? { calendar: calendar(month), groupName: '访客群' }
              : { error: { code: 'FORBIDDEN', message: '仅成员可访问', requestId: 'guest-403' } },
        statusCode: month === undefined || options.url.includes('/guest-calendar?') ? 200 : 403,
      });
    });
    vi.stubGlobal('wx', createWx(storage, request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);

    definition.onLoad.call(instance);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(instance.data.state).toBe('ready'));

    expect(instance.data.workspacePreloadQueue).toEqual(['profile']);
    expect(instance.data.workspaceMounted).toMatchObject({
      directory: false,
      profile: true,
      swap: false,
    });
    expect(instance.data.workspaceRequestCounts).toMatchObject({ directory: 0, swap: 0 });
  });

  it('opens approved member tools and blocks every manager-only route at the handler boundary', async () => {
    const storage = createStorage();
    const navigateTo = vi.fn();
    const runtime = createWx(storage, vi.fn());
    runtime.navigateTo = navigateTo;
    runtime.showToast = vi.fn();
    vi.stubGlobal('wx', runtime);
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);
    Object.assign(instance.data, {
      currentGroupId: 'group-1',
      groups: [groupSummary()],
      toolAccess: Object.fromEntries(
        Object.keys(instance.data.toolAccess).map((key) => [key, true]),
      ),
    });

    definition.handleOpenInsights.call(instance);
    expect(navigateTo).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: '/subpackages/insights/pages/insights/index?groupId=group-1',
      }),
    );
    definition.handleOpenNotifications.call(instance);
    expect(navigateTo).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: '/subpackages/insights/pages/notifications/index?groupId=group-1',
      }),
    );

    instance.data.toolAccess = Object.fromEntries(
      Object.keys(instance.data.toolAccess).map((key) => [key, true]),
    );
    const callCount = navigateTo.mock.calls.length;
    for (const handler of [
      definition.handleOpenManualSchedule,
      definition.handleOpenBackfill,
      definition.handleOpenSchedulingConfig,
      definition.handleOpenExports,
      definition.handleOpenQrVisitor,
      definition.handleOpenVisitorAccess,
      definition.handleOpenPlatformAccounts,
    ]) {
      handler.call(instance);
    }
    expect(navigateTo).toHaveBeenCalledTimes(callCount);
    expect(runtime.showToast).toHaveBeenLastCalledWith({
      icon: 'none',
      title: '当前账号无权访问此工具。',
    });
  });

  it('drops administrator tool access synchronously when switching to a member group', async () => {
    const storage = createStorage();
    const runtime = createWx(
      storage,
      vi.fn((options) => options.fail?.(new Error('offline'))),
    );
    vi.stubGlobal('wx', runtime);
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);
    Object.assign(instance.data, {
      currentGroupId: 'group-owner',
      groups: [{ id: 'group-owner', name: '管理群', role: 'owner', version: 1 }, groupSummary()],
      toolAccess: Object.fromEntries(
        Object.keys(instance.data.toolAccess).map((key) => [key, true]),
      ),
    });

    definition.handleGroupSelect.call(instance, {
      currentTarget: { dataset: { groupId: 'group-1' } },
    });

    expect(instance.data.currentGroupId).toBe('group-1');
    expect(instance.data.toolAccess).toMatchObject({
      groupSettings: true,
      insights: true,
      manualSchedule: false,
      platformAccounts: false,
    });
    await vi.waitFor(() => expect(instance.data.state).toBe('error'));
    definition.onHide.call(instance);
  });

  it('opens the notification Sheet only for a current group and accepts unread updates', async () => {
    const storage = createStorage();
    const runtime = createWx(storage, vi.fn());
    runtime.showToast = vi.fn();
    vi.stubGlobal('wx', runtime);
    await import('../src/pages/workbench/index.ts');
    const instance = createPageInstance(definition);
    Object.assign(instance.data, {
      currentGroupId: 'group-1',
      filterOpen: true,
      groupOpen: true,
    });

    definition.handleNotification.call(instance);
    expect(instance.data).toMatchObject({
      filterOpen: false,
      groupOpen: false,
      notificationAnimating: true,
      notificationSheetOpen: true,
    });

    definition.handleNotificationUnreadChanged.call(instance, {
      detail: { unreadCount: 4 },
    });
    expect(instance.data.notificationUnreadCount).toBe(4);
    definition.handleNotificationClose.call(instance);
    expect(instance.data.notificationSheetOpen).toBe(false);

    instance.data.currentGroupId = '';
    definition.handleNotification.call(instance);
    expect(instance.data.notificationSheetOpen).toBe(false);
    expect(runtime.showToast).toHaveBeenLastCalledWith({
      icon: 'none',
      title: '当前群组尚未准备好，请刷新后重试。',
    });
  });

  it.each(['read', 'resume'])(
    'does not let an old badge poll overwrite a %s or start a second timer',
    async (action) => {
      const requests = [];
      const timers = vi.spyOn(globalThis, 'setTimeout');
      const pendingTimers = () => timers.mock.calls.filter(([, delay]) => delay === 60000);
      const request = vi.fn((options) => {
        if (options.url.endsWith('/groups')) {
          options.success({ data: [groupSummary()], statusCode: 200 });
          return;
        }
        if (options.url.includes('/notifications/unread-count')) {
          requests.push(options);
          return;
        }
        const month = readBusinessMonth(options.url);
        options.success({
          data: month === undefined ? holidayApiGoldenResponse : calendar(month),
          statusCode: 200,
        });
      });
      vi.stubGlobal('wx', createWx(createStorage(), request));
      await import('../src/pages/workbench/index.ts');
      await enableTestClientCapabilities();
      const instance = createPageInstance(definition);
      definition.onLoad.call(instance);
      definition.onShow.call(instance);
      await vi.waitFor(() => expect(requests.length).toBe(1));
      requests[0].success({ data: { unreadCount: 3 }, statusCode: 200 });
      await vi.waitFor(() => expect(instance.data.notificationUnreadCount).toBe(3));
      clearTimeout(instance._notificationPollTimer);
      pendingTimers().at(-1)[0]();
      await vi.waitFor(() => expect(requests.length).toBe(2));
      if (action === 'resume') {
        definition.onHide.call(instance);
        definition.onShow.call(instance);
        await vi.waitFor(() => expect(requests.length).toBe(3));
        requests[2].success({ data: { unreadCount: 0 }, statusCode: 200 });
        await vi.waitFor(() => expect(instance.data.notificationUnreadCount).toBe(0));
      } else {
        definition.handleNotificationUnreadChanged.call(instance, { detail: { unreadCount: 0 } });
      }
      const scheduled = pendingTimers().length;
      requests[1].success({ data: { unreadCount: 3 }, statusCode: 200 });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(instance.data.notificationUnreadCount).toBe(0);
      expect(pendingTimers().length - scheduled).toBe(action === 'resume' ? 0 : 1);
      expect(instance._notificationPollTimer).toBeDefined();
    },
  );

  it('loads and clears the current-group unread badge with the workbench lifecycle', async () => {
    const storage = createStorage();
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups')) {
        options.success({ data: [groupSummary()], statusCode: 200 });
        return;
      }
      if (options.url.includes('/notifications/unread-count')) {
        options.success({ data: { unreadCount: 3 }, statusCode: 200 });
        return;
      }
      const month = readBusinessMonth(options.url);
      options.success({
        data: month === undefined ? holidayApiGoldenResponse : calendar(month),
        statusCode: 200,
      });
    });
    vi.stubGlobal('wx', createWx(storage, request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);

    definition.onLoad.call(instance);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(instance.data.notificationUnreadCount).toBe(3));
    expect(
      request.mock.calls.some(([options]) =>
        options.url.endsWith('/notifications/unread-count?groupId=group-1'),
      ),
    ).toBe(true);
    expect(setTimeoutSpy.mock.calls.some(([, milliseconds]) => milliseconds === 60_000)).toBe(true);

    instance.data.notificationSheetOpen = true;
    definition.onHide.call(instance);
    expect(instance.data.notificationSheetOpen).toBe(false);
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(instance.data.profileRefreshRevision).toBe(0);
    definition.onShow.call(instance);
    expect(instance.data.profileRefreshRevision).toBe(1);
    definition.onHide.call(instance);
  });

  it('commits the active month before starting best-effort adjacent reads and refreshes on resume', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TEST_NOW);
    const activeMonth = '2026-09';
    const storage = createStorage();
    let activeCalendarRequest;
    let activeHolidayRequest;
    let released = false;
    let instance;
    const adjacentStartStates = [];
    let groupReadCount = 0;
    const request = vi.fn((options) => {
      if (options.url.endsWith('/calendar-preferences')) {
        options.fail({ errMsg: 'request:fail test preferences unavailable' });
        return;
      }
      if (options.url.endsWith('/groups')) {
        groupReadCount += 1;
        options.success({ data: [groupSummary()], statusCode: 200 });
        return;
      }
      const month = readBusinessMonth(options.url);
      if (month === activeMonth && !released) {
        activeCalendarRequest = options;
        return;
      }
      if (options.url.includes('/holidays') && activeHolidayRequest === undefined && !released) {
        activeHolidayRequest = options;
        return;
      }
      if (month !== undefined) {
        adjacentStartStates.push(instance?.data.state);
        options.success({ data: calendar(month), statusCode: 200 });
      } else {
        options.success({ data: holidayApiGoldenResponse, statusCode: 200 });
      }
    });
    vi.stubGlobal('wx', createWx(storage, request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    instance = createPageInstance(definition);

    definition.onLoad.call(instance);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(activeCalendarRequest).toBeDefined());
    await vi.waitFor(() => expect(activeHolidayRequest).toBeDefined());
    expect(
      request.mock.calls.filter(([options]) => readBusinessMonth(options.url) !== undefined),
    ).toHaveLength(1);

    released = true;
    activeCalendarRequest.success({ data: calendar(activeMonth), statusCode: 200 });
    activeHolidayRequest.success({ data: holidayApiGoldenResponse, statusCode: 200 });
    await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
    await vi.waitFor(() => expect(adjacentStartStates.length).toBeGreaterThan(0));
    await vi.waitFor(() => expect(instance.monthResources.size).toBeGreaterThan(1));
    expect(adjacentStartStates.every((state) => state === 'ready')).toBe(true);
    expect(instance.calendar?.businessMonth).toBe(activeMonth);

    const serialBeforeHide = instance.requestSerial;
    definition.onHide.call(instance);
    expect(instance.isVisible).toBe(false);
    expect(instance.requestSerial).toBe(serialBeforeHide + 1);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(groupReadCount).toBeGreaterThan(1));
    expect(instance.isVisible).toBe(true);
  });

  it.each(
    ['month', 'week', 'list'].flatMap((targetView) => [
      { targetView, guest: false },
      { targetView, guest: true },
    ]),
  )(
    'applies the target $targetView preference with guest=$guest on each group switch',
    async ({ targetView, guest }) => {
      const firstId = '00000000-0000-4000-8000-000000000001';
      const secondId = '00000000-0000-4000-8000-000000000002';
      const otherView = targetView === 'month' ? 'list' : 'month';
      let rejectGroups = false;
      const request = vi.fn((options) => {
        if (rejectGroups && options.url.endsWith('/groups'))
          return options.success({ statusCode: 400, data: { code: 'BAD_REQUEST' } });
        if (options.url.endsWith('/groups'))
          return options.success({
            statusCode: 200,
            data: [
              { ...groupSummary(), id: firstId },
              { ...groupSummary(), id: secondId, role: guest ? 'guest' : 'member' },
            ],
          });
        if (options.url.includes('/guest-calendar/display-settings'))
          return options.success({
            statusCode: 200,
            data: {
              groupId: secondId,
              groupDefaultMonthShiftTypeId: null,
              groupDefaultView: targetView,
            },
          });
        if (options.url.endsWith('/calendar-preferences')) {
          const groupId = options.url.includes(firstId) ? firstId : secondId;
          const view = groupId === firstId ? otherView : targetView;
          return options.success({
            statusCode: 200,
            data: {
              canManageGroupDefaults: false,
              effectiveMonthShiftTypeId: null,
              effectiveView: view,
              groupDefaultMonthShiftTypeId: null,
              groupDefaultView: groupId === firstId ? targetView : otherView,
              groupId,
              memberDefaultMonthShiftTypeId: null,
              memberDefaultView: view,
              membershipId: groupId,
            },
          });
        }
        const month = readBusinessMonth(options.url);
        return options.success({
          statusCode: 200,
          data: month
            ? options.url.includes('/guest-calendar?')
              ? { calendar: { ...calendar(month), groupId: secondId }, groupName: '访客群' }
              : calendar(month)
            : holidayApiGoldenResponse,
        });
      });
      vi.stubGlobal('wx', createWx(createStorage(), request));
      await import('../src/pages/workbench/index.ts');
      await enableTestClientCapabilities();
      const instance = createPageInstance(definition);
      definition.onLoad.call(instance);
      definition.onShow.call(instance);
      await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
      await vi.waitFor(() => expect(instance.data.viewMode).toBe(otherView));
      definition.handleGroupSelect.call(instance, {
        currentTarget: { dataset: { groupId: secondId } },
      });
      await vi.waitFor(() => expect(instance.data.viewMode).toBe(targetView));
      await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
      definition.handleViewChange.call(instance, {
        currentTarget: { dataset: { view: otherView } },
      });
      const preferenceReads = () =>
        request.mock.calls.filter(
          ([options]) =>
            options.url.endsWith('/calendar-preferences') ||
            options.url.includes('/guest-calendar/display-settings'),
        ).length;
      const readsBeforeRefresh = preferenceReads();
      definition.onHide.call(instance);
      definition.onShow.call(instance);
      await vi.waitFor(() => expect(preferenceReads()).toBeGreaterThan(readsBeforeRefresh));
      await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
      expect(instance.data.viewMode).toBe(otherView);
      rejectGroups = true;
      definition.onHide.call(instance);
      definition.onShow.call(instance);
      await vi.waitFor(() => expect(instance.data.state).toBe('error'));
      expect(instance.data.viewMode).toBe(otherView);
      rejectGroups = false;
      definition.onHide.call(instance);
      definition.onShow.call(instance);
      await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
      expect(instance.data.viewMode).toBe(otherView);
      definition.handleGroupSelect.call(instance, {
        currentTarget: { dataset: { groupId: firstId } },
      });
      await vi.waitFor(() => expect(instance.data.currentGroupId).toBe(firstId));
      await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
      expect(instance.data.viewMode).toBe(otherView);
    },
  );

  it.each(['switch', 'hide'])(
    'scopes a slow group preference independently of calendar navigation (%s)',
    async (action) => {
      const groupId = '00000000-0000-4000-8000-000000000001';
      const officeId = '00000000-0000-4000-8000-000000000002';
      const aId = '00000000-0000-4000-8000-000000000003';
      let preferencesRequest;
      const request = vi.fn((options) => {
        if (options.url.endsWith('/groups'))
          return options.success({
            statusCode: 200,
            data: [{ ...groupSummary(), id: groupId, name: '头颈外科护士' }],
          });
        if (options.url.endsWith('/calendar-preferences')) {
          preferencesRequest = options;
          return;
        }
        const month = readBusinessMonth(options.url);
        if (month)
          return options.success({
            statusCode: 200,
            data: {
              ...calendar(month),
              groupId,
              shiftTypes: [
                {
                  ...calendarApiGoldenResponse.shiftTypes[0],
                  id: aId,
                  name: 'A班',
                  abbreviation: 'A',
                },
                {
                  ...calendarApiGoldenResponse.shiftTypes[0],
                  id: officeId,
                  name: '电脑班',
                  abbreviation: '电脑',
                },
              ],
              assignments: [
                {
                  ...calendarApiGoldenResponse.assignments[0],
                  businessDate: `${month}-12`,
                  shiftTypeId: aId,
                  shiftTypeName: 'A班',
                  shiftTypeAbbreviation: 'A',
                  actualMemberName: '人员甲',
                },
                {
                  ...calendarApiGoldenResponse.assignments[0],
                  id: 'office-row',
                  businessDate: `${month}-12`,
                  shiftTypeId: officeId,
                  shiftTypeName: '电脑班',
                  shiftTypeAbbreviation: '电脑',
                  actualMemberName: '人员乙',
                },
              ],
            },
          });
        return options.success({ statusCode: 200, data: holidayApiGoldenResponse });
      });
      vi.stubGlobal('wx', createWx(createStorage(), request));
      await import('../src/pages/workbench/index.ts');
      await enableTestClientCapabilities();
      const instance = createPageInstance(definition);
      definition.onLoad.call(instance);
      await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
      const response = {
        canManageGroupDefaults: false,
        effectiveMonthShiftTypeId: aId,
        effectiveView: 'month',
        groupDefaultMonthShiftTypeId: officeId,
        groupDefaultView: 'month',
        groupId,
        memberDefaultMonthShiftTypeId: aId,
        memberDefaultView: 'month',
        membershipId: groupId,
      };
      if (action === 'hide') {
        definition.onHide.call(instance);
        preferencesRequest.success({ statusCode: 200, data: response });
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(instance._groupMonthShiftTypeId).toBeUndefined();
        return;
      }
      definition.handleViewChange.call(instance, { currentTarget: { dataset: { view: 'week' } } });
      preferencesRequest.success({ statusCode: 200, data: response });
      await vi.waitFor(() => expect(instance._groupMonthShiftTypeId).toBe(officeId));
      expect(instance.data.viewMode).toBe('week');
      // Only the visible branch keeps its panels patched; switching to the month
      // view rebuilds them from the same view model the preference feeds.
      definition.handleViewChange.call(instance, { currentTarget: { dataset: { view: 'month' } } });
      await vi.waitFor(() =>
        expect(
          instance.data.monthPanels
            .flatMap((p) => p.cells)
            .find((c) => c.businessDate === `${activeMonth}-12`).person,
        ).toBe('人员乙'),
      );
      definition.onHide.call(instance);
    },
  );

  it('refreshes nurse status at the next boundary, clears timers on hide and resets manual card expansion', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-12T11:59:59+08:00'));
    vi.stubGlobal('wx', createWx(createStorage(), vi.fn()));
    await import('../src/pages/workbench/index.ts');
    const instance = createPageInstance(definition);
    instance.requestOwnerId = 'user-1';
    instance.calendar = {
      ...calendarApiGoldenResponse,
      assignments: [
        {
          ...calendarApiGoldenResponse.assignments[0],
          businessDate: '2026-09-12',
          shiftTypeId: 'D',
          shiftTypeName: 'D班',
          shiftTypeAbbreviation: 'D',
        },
      ],
    };
    instance.holidays = holidayApiGoldenResponse;
    instance.data.currentGroupName = '头颈外科护士';
    instance.data.currentGroupId = 'group-1';
    definition.handleWeekDaySelect.call(instance, {
      currentTarget: { dataset: { businessDate: '2026-09-12' } },
    });
    expect(instance.data.selectedDetails[0].dutyState).toBe('working');
    await vi.advanceTimersByTimeAsync(1000);
    expect(instance.data.selectedDetails[0].dutyState).toBe('rest');
    expect(instance.data.shiftCardExpansion.expanded.D).toBe(false);
    definition.handleShiftCardToggle.call(instance, { currentTarget: { dataset: { key: 'D' } } });
    expect(instance.data.shiftCardExpansion.expanded.D).toBe(true);
    definition.onHide.call(instance);
    expect(instance._dutyTimer).toBeUndefined();
    definition.onShow.call(instance);
    expect(instance.data.shiftCardExpansion.expanded.D).toBe(false);
    definition.onHide.call(instance);
    await vi.advanceTimersByTimeAsync(0);
  });

  it('clears the previous account before the foreground status refresh', async () => {
    vi.stubGlobal('wx', createWx(createStorage(), vi.fn()));
    await import('../src/pages/workbench/index.ts');
    const instance = createPageInstance(definition);
    instance.requestOwnerId = 'previous-account';
    instance.data.currentGroupId = 'previous-group';
    instance.data.canManageScheduleTools = true;
    instance.data.groups = [{ ...groupSummary(), id: 'previous-group', role: 'owner' }];
    instance.data.directoryPermissionContextReady = true;
    instance.calendar = calendar(activeMonth);
    instance.holidays = holidayApiGoldenResponse;
    definition.onShow.call(instance);
    expect(instance.calendar).toBeUndefined();
    expect(instance.data.selectedDetails).toEqual([]);
    expect(instance.data.currentGroupId).toBe('');
    expect(instance.data.groups).toEqual([]);
    expect(instance.data.canManageScheduleTools).toBe(false);
    expect(instance.data.directoryPermissionContextReady).toBe(false);
  });

  it.each(['2026-09-07', '2026-08-31'])(
    'keeps deterministic week height on date selection (%s)',
    async (weekStart) => {
      const runtime = createWx(createStorage(), vi.fn());
      runtime.nextTick = vi.fn();
      runtime.createSelectorQuery = vi.fn();
      vi.stubGlobal('wx', runtime);
      await import('../src/pages/workbench/index.ts');
      const instance = createPageInstance(definition);
      instance.calendar = calendar(activeMonth);
      instance.holidays = holidayApiGoldenResponse;
      instance.data.viewMode = 'week';
      instance.data.weekStart = weekStart;
      instance.data.businessMonth = weekStart.slice(0, 7);
      instance.data.selectedDate = weekStart;
      definition.onResize.call(instance);
      const height = instance.data.weekGridHeight;
      expect(height).toBeGreaterThanOrEqual(112);
      const heights = [];
      const selectionPatches = [];
      const setData = instance.setData;
      instance.setData = function (patch, callback) {
        selectionPatches.push(patch);
        if ('weekGridHeight' in patch) heights.push(patch.weekGridHeight);
        setData.call(this, patch, callback);
      };
      definition.handleWeekDaySelect.call(instance, {
        currentTarget: {
          dataset: { businessDate: instance.data.weekPanels[1].days[1].businessDate },
        },
      });
      expect(instance.data.weekGridHeight).toBe(height);
      expect(heights).toEqual([]);
      expect(
        selectionPatches.some((patch) => 'weekPanels' in patch || 'weekGridHeight' in patch),
      ).toBe(false);
      expect(instance.data.monthPanels.every((panel) => panel.rowHeight === 62)).toBe(true);
      expect(runtime.nextTick).not.toHaveBeenCalled();
      expect(runtime.createSelectorQuery).not.toHaveBeenCalled();
      definition.onResize.call(instance);
      expect(instance.data.weekGridHeight).toBe(height);
    },
  );

  it('never serves a cached month after an online 403 and removes the departed group snapshot', async () => {
    const now = Date.now();
    const sanitizedCalendar = calendar(activeMonth);
    sanitizedCalendar.members = sanitizedCalendar.members.map((member) => {
      const sanitized = { ...member };
      delete sanitized.mobilePhone;
      return sanitized;
    });
    const storage = createStorage({
      [`schedule.wechat.workbench.cache.v2:user-1:group-1:${activeMonth}`]: {
        calendar: sanitizedCalendar,
        holidays: holidayApiGoldenResponse,
        savedAt: now,
      },
      'schedule.wechat.workbench.current-group': { groupId: 'group-1', ownerId: 'user-1' },
      'schedule.wechat.workbench.groups.v2:user-1': {
        groups: [groupSummary()],
        savedAt: now,
      },
    });
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups')) {
        options.success({ data: [groupSummary()], statusCode: 200 });
        return;
      }
      if (readBusinessMonth(options.url) !== undefined) {
        options.success({ data: {}, statusCode: 403 });
        return;
      }
      options.success({ data: holidayApiGoldenResponse, statusCode: 200 });
    });
    vi.stubGlobal('wx', createWx(storage, request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);

    definition.onLoad.call(instance);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(instance.data.state).toBe('error'));
    expect(instance.data.offlineNotice).toBe('');
    expect([...storage.keys()].some((key) => key.includes('cache.v2:user-1:group-1'))).toBe(false);
    expect(storage.has('schedule.wechat.workbench.groups.v2:user-1')).toBe(false);
  });

  it('uses only the current week content for deterministic height', async () => {
    const runtime = createWx(createStorage(), vi.fn());
    runtime.nextTick = vi.fn();
    runtime.createSelectorQuery = vi.fn();
    vi.stubGlobal('wx', runtime);
    await import('../src/pages/workbench/index.ts');
    const instance = createPageInstance(definition);
    instance.calendar = calendar('2026-09');
    const sample = structuredClone(calendarApiGoldenResponse.assignments[0]);
    instance.calendar.assignments = Array.from({ length: 50 }, (_, i) => ({
      ...sample,
      id: `neighbor-${i}`,
      actualMemberName: '邻周长姓名',
      businessDate: '2026-09-15',
    }));
    instance.holidays = { year: 2026, confirmed: true, dates: [] };
    Object.assign(instance.data, {
      viewMode: 'week',
      weekStart: '2026-09-07',
      selectedDate: '2026-09-07',
      businessMonth: '2026-09',
    });
    definition.onResize.call(instance);
    const initialHeight = instance.data.weekGridHeight;
    expect(initialHeight).toBeLessThan(200);
    instance.calendar.assignments.push(
      ...Array.from({ length: 4 }, (_, index) => ({
        ...sample,
        id: `current-${index}`,
        actualMemberName: '当前周长姓名',
        businessDate: '2026-09-07',
      })),
    );
    definition.onResize.call(instance);
    const currentHeight = instance.data.weekGridHeight;
    expect(currentHeight).toBeGreaterThan(initialHeight);
    instance.calendar.assignments.push({
      ...sample,
      id: 'neighbor-new',
      businessDate: '2026-09-15',
    });
    definition.onResize.call(instance);
    expect(instance.data.weekGridHeight).toBe(currentHeight);
    expect(runtime.nextTick).not.toHaveBeenCalled();
    expect(runtime.createSelectorQuery).not.toHaveBeenCalled();
    definition.handleWeekDaySelect.call(instance, {
      currentTarget: { dataset: { businessDate: '2026-09-08' } },
    });
    definition.handleWeekDaySelect.call(instance, {
      currentTarget: { dataset: { businessDate: '2026-09-09' } },
    });
    expect(
      instance.data.weekPanels[1].days
        .filter((day) => day.isSelected)
        .map((day) => day.businessDate),
    ).toEqual(['2026-09-09']);
  });

  it('shows the last validated month names before the group response and keeps them during refresh', async () => {
    const groupId = '00000000-0000-4000-8000-000000000001';
    const shiftId = '00000000-0000-4000-8000-000000000002';
    const group = { ...groupSummary(), id: groupId };
    const storage = createStorage();
    const reads = [];
    let pendingGroups;
    let pendingPreferences;
    let refreshing = false;
    const prefs = {
      canManageGroupDefaults: false,
      effectiveMonthShiftTypeId: shiftId,
      effectiveView: 'month',
      groupDefaultMonthShiftTypeId: shiftId,
      groupDefaultView: 'month',
      groupId,
      memberDefaultMonthShiftTypeId: null,
      memberDefaultView: null,
      membershipId: groupId,
    };
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups')) {
        if (refreshing) pendingGroups = options;
        else options.success({ statusCode: 200, data: [group] });
        return;
      }
      if (options.url.endsWith('/calendar-preferences')) {
        if (refreshing) pendingPreferences = options;
        else options.success({ statusCode: 200, data: prefs });
        return;
      }
      if (options.url.includes('/calendar-changes')) return;
      const month = readBusinessMonth(options.url);
      if (month) {
        const assignment = calendarApiGoldenResponse.assignments[0];
        return options.success({
          statusCode: 200,
          data: {
            ...calendar(month),
            groupId,
            assignments: [
              { ...assignment, actualMemberName: '甲', businessDate: month + '-12' },
              {
                ...assignment,
                id: 'second',
                shiftTypeId: shiftId,
                actualMemberName: '乙',
                businessDate: month + '-12',
              },
            ],
          },
        });
      }
      options.success({ statusCode: 200, data: holidayApiGoldenResponse });
    });
    const runtime = createWx(storage, request);
    vi.spyOn(runtime, 'getStorageSync').mockImplementation((key) => {
      if (key.includes('workbench.cache.v2:')) reads.push(key);
      return storage.get(key);
    });
    vi.stubGlobal('wx', runtime);
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const first = createPageInstance(definition);
    definition.onLoad.call(first);
    await vi.waitFor(() => expect(first.monthResources.size).toBe(7));
    definition.onHide.call(first);

    refreshing = true;
    reads.length = 0;
    const second = createPageInstance(definition);
    const activePerson = () =>
      second.data.monthPanels
        .flatMap((p) => p.cells)
        .find((c) => c.businessDate === activeMonth + '-12')?.person;
    definition.onLoad.call(second);
    await vi.waitFor(() => expect(pendingGroups).toBeDefined());
    expect(activePerson()).toBe('乙');
    expect(reads).toHaveLength(1);
    expect(second.data.directoryPermissionContextReady).toBe(false);
    expect(second.data.currentGroupId).toBe('');
    expect(second.data.offlineNotice).toContain('核对');

    pendingGroups.success({ statusCode: 200, data: [group] });
    await vi.waitFor(() => expect(pendingPreferences).toBeDefined());
    expect(activePerson()).toBe('乙');
    expect(reads.length).toBeLessThanOrEqual(8);
    pendingPreferences.success({
      statusCode: 200,
      data: { ...prefs, groupDefaultMonthShiftTypeId: null },
    });
    await vi.waitFor(() => expect(activePerson()).toBe('甲'));
  });

  it.each(['other-owner', 'expired', 'guest', 'revoked', 'account-changed'])(
    'prevents a startup snapshot from outliving its authorization (%s)',
    async (scenario) => {
      const now = Date.now();
      const group = groupSummary();
      if (scenario === 'guest') group.role = 'guest';
      const key = 'schedule.wechat.workbench.cache.v2:user-1:group-1:' + activeMonth;
      const storage = createStorage({
        [key]: {
          savedAt: scenario === 'expired' ? now - DAY : now,
          calendar: calendar(activeMonth),
          holidayYear: Number(activeMonth.slice(0, 4)),
        },
        'schedule.wechat.workbench.current-group': {
          ownerId: scenario === 'other-owner' ? 'user-2' : 'user-1',
          groupId: group.id,
          display: {
            savedAt: now,
            role: group.role,
            version: group.version,
            monthShiftTypeId: null,
            view: 'list',
          },
        },
        'schedule.wechat.workbench.groups.v2:user-1': { groups: [group], savedAt: now },
      });
      let pending;
      vi.stubGlobal(
        'wx',
        createWx(storage, (request) => {
          if (request.url.endsWith('/groups')) pending = request;
        }),
      );
      await import('../src/pages/workbench/index.ts');
      await enableTestClientCapabilities();
      const instance = createPageInstance(definition);
      definition.onLoad.call(instance);
      await vi.waitFor(() => expect(pending).toBeDefined());
      if (scenario === 'revoked' || scenario === 'account-changed') {
        expect(instance.data.viewMode).toBe('list');
        expect(instance.calendar).toBeDefined();
        if (scenario === 'account-changed') {
          const session = storage.get('schedule.wechat.session');
          storage.set('schedule.wechat.session', {
            ...session,
            profile: { ...session.profile, id: 'other' },
          });
        }
        pending.success({ statusCode: 403, data: { code: 'FORBIDDEN' } });
        await vi.waitFor(() => expect(instance.calendar).toBeUndefined());
        expect(instance.data.listPanels).toEqual([]);
        if (scenario === 'revoked') expect(storage.has(key)).toBe(false);
      } else {
        expect(instance.calendar).toBeUndefined();
        expect(instance.data.state).toBe('loading');
      }
    },
  );

  it.each([401, 403])(
    'clears the visible schedule after a delayed adjacent month denial (%s)',
    async (statusCode) => {
      const storage = createStorage();
      const session = storage.get('schedule.wechat.session');
      storage.set('schedule.wechat.session', { ...session, authMethod: 'password' });
      let held;
      const request = vi.fn((options) => {
        if (options.url.endsWith('/groups'))
          return options.success({ statusCode: 200, data: [{ ...groupSummary(), role: 'owner' }] });
        const month = readBusinessMonth(options.url);
        if (month && month !== activeMonth && !held) {
          held = options;
          return;
        }
        options.success({
          statusCode: 200,
          data: month ? calendar(month) : holidayApiGoldenResponse,
        });
      });
      vi.stubGlobal('wx', createWx(storage, request));
      await import('../src/pages/workbench/index.ts');
      await enableTestClientCapabilities();
      const instance = createPageInstance(definition);
      definition.onLoad.call(instance);
      await vi.waitFor(() => expect(held).toBeDefined());
      expect(instance.data.canManageScheduleTools).toBe(true);
      held.success({
        statusCode,
        data: { code: statusCode === 401 ? 'AUTHENTICATION_REQUIRED' : 'FORBIDDEN' },
      });
      await vi.waitFor(() => expect(instance.data.state).toBe('error'));
      expect(instance.calendar).toBeUndefined();
      expect(instance.data.canManageScheduleTools).toBe(false);
      expect(instance.data.currentGroupId).toBe('');
      expect(instance.data.canReLogin).toBe(statusCode === 401);
    },
  );

  it('keeps foreground role revalidation when leaving week view before groups return', async () => {
    let pending;
    let resumed = false;
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups')) {
        if (resumed) pending = options;
        else options.success({ statusCode: 200, data: [{ ...groupSummary(), role: 'owner' }] });
        return;
      }
      const month = readBusinessMonth(options.url);
      options.success({
        statusCode: 200,
        data: month ? calendar(month) : holidayApiGoldenResponse,
      });
    });
    vi.stubGlobal('wx', createWx(createStorage(), request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const page = createPageInstance(definition);
    definition.onLoad.call(page);
    definition.onShow.call(page);
    await vi.waitFor(() => expect(page.data.workspaceReady.calendar).toBe(true));
    definition.handleViewChange.call(page, { currentTarget: { dataset: { view: 'week' } } });
    definition.onHide.call(page);
    resumed = true;
    definition.onShow.call(page);
    await vi.waitFor(() => expect(pending).toBeDefined());
    definition.handleViewChange.call(page, { currentTarget: { dataset: { view: 'month' } } });
    pending.success({ statusCode: 200, data: [groupSummary()] });
    await vi.waitFor(() => expect(page.data.canManageScheduleTools).toBe(false));
    expect(page.data.currentGroupRoleKind).toBe('member');
  });

  it('offers a new login when the session expires while the group list is pending', async () => {
    const storage = createStorage();
    let pending;
    vi.stubGlobal(
      'wx',
      createWx(storage, (request) => {
        if (request.url.endsWith('/groups')) pending = request;
      }),
    );
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);
    definition.onLoad.call(instance);
    await vi.waitFor(() => expect(pending).toBeDefined());
    storage.delete('schedule.wechat.session');
    pending.success({ statusCode: 401, data: { code: 'AUTHENTICATION_REQUIRED' } });
    await vi.waitFor(() => expect(instance.data.state).toBe('error'));
    expect(instance.data.canReLogin).toBe(true);
    expect(instance.data.currentGroupId).toBe('');
  });

  it('lets the active month finish before starting the password reminder request', async () => {
    let groups;
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups')) {
        groups = options;
        return;
      }
      if (options.url.endsWith('/auth/password/status')) {
        return options.success({
          statusCode: 200,
          data: { hasPassword: true, mustChangePassword: false },
        });
      }
      const month = readBusinessMonth(options.url);
      options.success({
        statusCode: 200,
        data: month ? calendar(month) : holidayApiGoldenResponse,
      });
    });
    vi.stubGlobal('wx', createWx(createStorage(), request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const page = createPageInstance(definition);
    definition.onLoad.call(page);
    definition.onReady.call(page);
    await vi.waitFor(() => expect(groups).toBeDefined());
    const reminders = () =>
      request.mock.calls.filter(([o]) => o.url.endsWith('/auth/password/status'));
    expect(reminders()).toHaveLength(0);
    groups.success({ statusCode: 200, data: [groupSummary()] });
    await vi.waitFor(() => expect(reminders()).toHaveLength(1));
    expect(page.data.state).toBe('ready');
  });

  it('cold-starts from the same-owner 24-hour snapshot when every network read fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TEST_NOW);
    const activeMonth = '2026-09';
    const now = Date.now();
    const cachedCalendar = calendar(activeMonth);
    cachedCalendar.members = cachedCalendar.members.map((member) => {
      const sanitized = { ...member };
      delete sanitized.mobilePhone;
      return sanitized;
    });
    const storage = createStorage({
      [`schedule.wechat.workbench.cache.v2:user-1:group-1:${activeMonth}`]: {
        calendar: cachedCalendar,
        holidays: holidayApiGoldenResponse,
        savedAt: now,
      },
      'schedule.wechat.workbench.current-group': { groupId: 'group-1', ownerId: 'user-1' },
      'schedule.wechat.workbench.groups.v2:user-1': {
        groups: [{ id: 'group-1', name: '急诊科', role: 'member', version: 1 }],
        savedAt: now,
      },
    });
    const request = vi.fn((options) => options.fail(new Error('offline')));
    vi.stubGlobal('wx', createWx(storage, request));
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);

    definition.onLoad.call(instance);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(instance.data.state).toBe('offline'), { timeout: 4_000 });
    expect(instance.data.currentGroupName).toBe('急诊科');
    expect(instance.data.offlineNotice).toContain('离线只读');
    expect(instance.calendar?.businessMonth).toBe(activeMonth);
  });

  it('measures cold-start through the first ready setData callback on the explicit route', async () => {
    const storage = createStorage();
    const now = vi
      .fn()
      .mockReturnValueOnce(100)
      .mockReturnValueOnce(600)
      .mockReturnValueOnce(700)
      .mockReturnValueOnce(1100);
    const request = vi.fn((options) => {
      if (options.url.endsWith('/groups')) {
        options.success({ data: [groupSummary()], statusCode: 200 });
        return;
      }
      const month = readBusinessMonth(options.url);
      options.success({
        data: month === undefined ? holidayApiGoldenResponse : calendar(month),
        statusCode: 200,
      });
    });
    const runtime = createWx(storage, request);
    runtime.getPerformance = () => ({ now });
    vi.stubGlobal('wx', runtime);
    await import('../src/pages/workbench/index.ts');
    await enableTestClientCapabilities();
    const instance = createPageInstance(definition);

    definition.onLoad.call(instance, { performance: '1' });
    definition.onShow.call(instance);

    await vi.waitFor(() => expect(instance.data.state).toBe('ready'));
    expect(instance.data.performanceEvidence).toContain('工作台可交互 500ms');

    definition.onHide.call(instance);
    definition.onShow.call(instance);
    await vi.waitFor(() => expect(instance.data.performanceEvidence).toContain('前台恢复 400ms'));
    expect(now).toHaveBeenCalledTimes(4);
  });
});

function createStorage(extra = {}) {
  return new Map([
    [
      'schedule.wechat.session',
      {
        clientVersion: 'test',
        expiresAt: new Date(Date.now() + 30 * DAY).toISOString(),
        profile: { id: 'user-1', realName: '林医生', version: 1 },
        token: 'test-token',
      },
    ],
    ...Object.entries(extra),
  ]);
}

function createWx(storage, request, diagnosticsAllowed = false) {
  return {
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop', version: 'test' } }),
    getMenuButtonBoundingClientRect: () => ({
      bottom: 56,
      height: 32,
      left: 300,
      right: 380,
      top: 24,
      width: 80,
    }),
    getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    getStorageSync: (key) => storage.get(key),
    getWindowInfo: () => ({
      safeArea: { bottom: 844, height: 820, left: 0, right: 390, top: 24, width: 390 },
      screenHeight: 844,
      statusBarHeight: 24,
      windowHeight: 844,
      windowWidth: 390,
    }),
    removeStorageSync: (key) => storage.delete(key),
    request: (options) =>
      options.url.endsWith('/me/diagnostics-access')
        ? options.success({ data: { allowed: diagnosticsAllowed }, statusCode: 200 })
        : request(options),
    setStorageSync: (key, value) => storage.set(key, value),
  };
}

function createPageInstance(pageDefinition) {
  const data = structuredClone(pageDefinition.data);
  const instance = {
    ...pageDefinition,
    calendar: undefined,
    hasShown: false,
    holidays: undefined,
    isVisible: true,
    monthLocateTarget: undefined,
    monthResources: new Map(),
    pendingListTarget: undefined,
    pendingScrollTarget: undefined,
    pendingWeekTarget: undefined,
    requestSerial: 0,
    selectComponent: () => undefined,
    data,
    setData(patch, callback) {
      for (const [key, value] of Object.entries(patch)) {
        const segments = key.replace(/\[(\d+)\]/gu, '.$1').split('.');
        let target = data;
        for (const segment of segments.slice(0, -1)) target = target[segment];
        target[segments.at(-1)] = value;
      }
      callback?.();
    },
  };
  livePages.push(instance);
  return instance;
}

function groupSummary() {
  return { id: 'group-1', name: '急诊科', role: 'member', version: 1 };
}

function calendar(businessMonth) {
  return {
    ...structuredClone(calendarApiGoldenResponse),
    assignments: [],
    businessMonth,
    groupId: 'group-1',
  };
}

function readBusinessMonth(url) {
  const match = /[?&]businessMonth=(\d{4}-\d{2})/u.exec(url);
  return match?.[1];
}
