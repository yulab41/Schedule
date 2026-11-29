import {
  calendarReadEndpoints,
  calendarReadModelDecoder,
  createAuthenticationRequiredError,
  createCalendarPreferencesClient,
  createCompactDecoder,
  defineClientEndpoint,
  createGuestCalendarDisplaySettingsClient,
  type GuestCalendarDisplaySettingsClient,
  createCalendarReadClient,
  createAccountOpenClient,
  createGroupMobilePhoneConsentClient,
  createInsightsReadClient,
  createP9InsightsActionsClient,
  createHttpClientError,
  createQrVisitorWriteClient,
  createInvalidResponseError,
  createManualScheduleClient,
  createNotificationPreferencesClient,
  createDirectoryReadClient,
  createNetworkError,
  createOrganizationReadClient,
  createOrganizationWriteClient,
  createSchedulingConfigWriteClient,
  createPastScheduleClient,
  createPlatformIdentityWriteClient,
  createPlatformAccountClient,
  createSchedulePublicationClient,
  createVisitorAccessReadClient,
  createWorkflowClient,
  holidayReadModelDecoder,
  groupMemberListDecoder,
  groupSummaryListDecoder,
  type CalendarPreferencesClient,
  type CalendarReadClient,
  type ClientTransport,
  type GroupMobilePhoneConsentClient,
  type InsightsReadClient,
  type P9InsightsActionsClient,
  type QrVisitorWriteClient,
  type ManualScheduleClient,
  type NotificationPreferencesClient,
  type DirectoryReadClient,
  type OrganizationReadClient,
  type OrganizationWriteClient,
  type SchedulingConfigWriteClient,
  type PastScheduleClient,
  type PlatformIdentityWriteClient,
  type SchedulePublicationClient,
  type WorkflowClient,
  type VisitorAccessReadClient,
} from '@schedule/client-core';
import type { ClientEndpoint } from '@schedule/client-core';
import type { PlatformMeResponse } from '@schedule/contracts';
import {
  requireClientCapability,
  type ClientCapabilityRequirement,
} from '../app/client-capability-store.js';
import {
  executeWxJsonRequest,
  WxRequestNetworkError,
  WxRequestStaleSessionError,
  type WxJsonRequest,
  type WxJsonRequestOptions,
  type WxJsonRequestSuccess,
} from './wx-request-executor.js';
import type { RuntimeRequestDiagnosticObserver } from './runtime-diagnostics-types.js';

export type { WxJsonRequest, WxJsonRequestOptions, WxJsonRequestSuccess };

export interface RuntimeWechatRequestAuthentication {
  readonly getPrivacyAccessToken?: () => string | undefined;
  readonly awaitAccessToken: () => Promise<string | undefined>;
  readonly finalizeUnauthorized: (failedToken: string) => void;
  readonly getSessionGeneration: () => number;
  readonly recoverAccessToken: (failedToken: string) => Promise<string | undefined>;
}

type CapabilityResolver = (
  endpoint: ClientEndpoint<unknown, unknown>,
  input: unknown,
) => ClientCapabilityRequirement;

export function decodeCalendarReadPayload(value: unknown): unknown | undefined {
  const decoded = calendarReadModelDecoder.safeDecode(value);
  return decoded.success ? decoded.data : undefined;
}

export function decodeHolidayReadPayload(value: unknown): unknown | undefined {
  const decoded = holidayReadModelDecoder.safeDecode(value);
  return decoded.success ? decoded.data : undefined;
}

export function decodeOrganizationGroups(value: unknown): unknown | undefined {
  const decoded = groupSummaryListDecoder.safeDecode(value);
  return decoded.success ? decoded.data : undefined;
}

export function decodeOrganizationGroupMembers(value: unknown): unknown | undefined {
  const decoded = groupMemberListDecoder.safeDecode(value);
  return decoded.success ? decoded.data : undefined;
}

export function getCalendarReadPath(groupId: string, businessMonth: string): string {
  return calendarReadEndpoints.calendar.path({ businessMonth, groupId });
}

export function createWxJsonTransport(options: {
  readonly apiBaseUrl: string;
  readonly awaitAccessToken?: (() => Promise<string | undefined>) | undefined;
  readonly capability: ClientCapabilityRequirement | CapabilityResolver;
  readonly delay?: ((milliseconds: number) => Promise<void>) | undefined;
  readonly diagnosticObserver?: RuntimeRequestDiagnosticObserver | undefined;
  readonly finalizeUnauthorized?: ((failedToken: string) => void) | undefined;
  readonly getSessionGeneration?: (() => number) | undefined;
  readonly getAccessToken: () => string | undefined;
  readonly isRequestContextCurrent?: (() => boolean) | undefined;
  readonly recoverAccessToken?: ((failedToken: string) => Promise<string | undefined>) | undefined;
  readonly sessionGeneration?: (() => number) | undefined;
  readonly timeout?: number | undefined;
  readonly request: WxJsonRequest;
}): ClientTransport {
  const baseUrl = options.apiBaseUrl.replace(/\/$/u, '');
  return {
    async request(endpoint, input) {
      try {
        const idempotencyKey = endpoint.idempotencyKey?.(input);
        const body = endpoint.body?.(input);
        const path = endpoint.path(input);
        const capability =
          typeof options.capability === 'function'
            ? options.capability(endpoint as ClientEndpoint<unknown, unknown>, input)
            : options.capability;
        const diagnosticsEnabled = options.diagnosticObserver?.shouldObserve(endpoint.id) === true;
        const capabilityStartedAt = diagnosticsEnabled ? Date.now() : 0;
        await requireClientCapability(capability);
        const capabilityWaitMs = diagnosticsEnabled ? Date.now() - capabilityStartedAt : 0;
        assertRequestContextCurrent(options.isRequestContextCurrent);
        const contextStartedAt = diagnosticsEnabled ? Date.now() : 0;
        let accessToken = endpoint.auth === 'bearer' ? options.getAccessToken() : undefined;
        if (
          endpoint.auth === 'bearer' &&
          (accessToken === undefined || accessToken.length === 0) &&
          options.awaitAccessToken !== undefined
        ) {
          accessToken = await options.awaitAccessToken();
        }
        assertRequestContextCurrent(options.isRequestContextCurrent);
        const contextWaitMs = diagnosticsEnabled ? Date.now() - contextStartedAt : 0;
        if (endpoint.auth === 'bearer' && (accessToken === undefined || accessToken.length === 0)) {
          throw createAuthenticationRequiredError();
        }
        const response = await executeWxJsonRequest({
          ...(accessToken === undefined
            ? {}
            : {
                authentication: {
                  accessToken,
                  ...(options.finalizeUnauthorized === undefined
                    ? {}
                    : { finalizeUnauthorized: options.finalizeUnauthorized }),
                  ...(options.getSessionGeneration === undefined
                    ? {}
                    : { getSessionGeneration: options.getSessionGeneration }),
                  ...(options.recoverAccessToken === undefined
                    ? {}
                    : { recoverAccessToken: options.recoverAccessToken }),
                  ...(options.sessionGeneration === undefined
                    ? {}
                    : { sessionGeneration: options.sessionGeneration() }),
                },
              }),
          capability,
          diagnosticEndpoint: endpoint.id,
          ...(diagnosticsEnabled
            ? { diagnosticPreflight: { capabilityWaitMs, contextWaitMs } }
            : {}),
          diagnosticProfileEnabled: diagnosticsEnabled,
          ...(diagnosticsEnabled && options.diagnosticObserver !== undefined
            ? { diagnosticObserver: options.diagnosticObserver }
            : {}),
          ...(body === undefined ? {} : { data: body }),
          ...(options.delay === undefined ? {} : { delay: options.delay }),
          ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
          ...(diagnosticsEnabled && options.diagnosticObserver?.header !== undefined
            ? { header: options.diagnosticObserver.header }
            : {}),
          method: endpoint.method,
          request: options.request,
          ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
          url: `${baseUrl}${path}`,
        });
        if (response.statusCode < 200 || response.statusCode >= 300) {
          throw createHttpClientError(response.statusCode, response.data);
        }
        const decoded = endpoint.decoder.safeDecode(response.data);
        if (!decoded.success) throw createInvalidResponseError(response.statusCode);
        return decoded.data;
      } catch (error) {
        if (error instanceof WxRequestNetworkError) throw createNetworkError();
        if (error instanceof WxRequestStaleSessionError) throw createAuthenticationRequiredError();
        if (error instanceof Error) throw error;
        throw createNetworkError();
      }
    },
  };
}

function createRuntimeWxJsonTransport(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
  capability: ClientCapabilityRequirement | CapabilityResolver = 'core',
  diagnosticObserver?: RuntimeRequestDiagnosticObserver,
  isRequestContextCurrent?: () => boolean,
): ClientTransport {
  return createWxJsonTransport({
    apiBaseUrl: __MINIPROGRAM_API_BASE_URL__,
    capability,
    ...(diagnosticObserver === undefined ? {} : { diagnosticObserver }),
    ...(authentication === undefined
      ? {}
      : {
          awaitAccessToken: authentication.awaitAccessToken,
          finalizeUnauthorized: authentication.finalizeUnauthorized,
          getSessionGeneration: authentication.getSessionGeneration,
          recoverAccessToken: authentication.recoverAccessToken,
          sessionGeneration: authentication.getSessionGeneration,
        }),
    getAccessToken,
    ...(isRequestContextCurrent === undefined ? {} : { isRequestContextCurrent }),
    request: (requestOptions) => wx.request(requestOptions),
  });
}

const platformMeEndpoint = /* @__PURE__ */ defineClientEndpoint<
  Record<string, never>,
  PlatformMeResponse
>({
  id: 'platform.me',
  auth: 'bearer',
  method: 'GET',
  path: () => '/platform/me',
  decoder: /* @__PURE__ */ createCompactDecoder<PlatformMeResponse>({
    type: 'object',
    properties: { isPlatformAdmin: { type: 'boolean' } },
    required: ['isPlatformAdmin'],
    additionalProperties: false,
  }),
});

export function readRuntimePlatformMe(
  getAccessToken: () => string | undefined,
  authentication: RuntimeWechatRequestAuthentication,
): Promise<PlatformMeResponse> {
  return createRuntimeWxJsonTransport(getAccessToken, authentication).request(
    platformMeEndpoint,
    {},
  );
}

export function createRuntimeManualScheduleClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): ManualScheduleClient {
  return createManualScheduleClient(createRuntimeWxJsonTransport(getAccessToken, authentication));
}

export function createRuntimeGroupMobilePhoneConsentClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): GroupMobilePhoneConsentClient {
  const regular = createRuntimeWxJsonTransport(
    getAccessToken,
    authentication,
    resolvePhoneConsentCapability,
  );
  const privacy = createWxJsonTransport({
    apiBaseUrl: __MINIPROGRAM_API_BASE_URL__,
    capability: 'bypass',
    getAccessToken: authentication?.getPrivacyAccessToken ?? getAccessToken,
    getSessionGeneration: authentication?.getSessionGeneration,
    sessionGeneration: authentication?.getSessionGeneration,
    request: (options) => wx.request(options),
  });
  return createGroupMobilePhoneConsentClient({
    request(endpoint, input) {
      return (
        resolvePhoneConsentCapability(endpoint, input) === 'bypass' ? privacy : regular
      ).request(endpoint, input);
    },
  });
}

export function createRuntimeSchedulePublicationClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): SchedulePublicationClient {
  return createSchedulePublicationClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication),
  );
}

export function createRuntimePastScheduleClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): PastScheduleClient {
  return createPastScheduleClient(createRuntimeWxJsonTransport(getAccessToken, authentication));
}

export function createRuntimeCalendarReadClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): CalendarReadClient {
  return createCalendarReadClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, (endpoint) =>
      endpoint.id.includes('guest') || endpoint.id === 'calendar.resolve-visitor'
        ? 'guest'
        : 'core',
    ),
  );
}

export function createRuntimeCalendarPreferencesClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): CalendarPreferencesClient {
  return createCalendarPreferencesClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication),
  );
}

export function createRuntimeGuestCalendarDisplaySettingsClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): GuestCalendarDisplaySettingsClient {
  return createGuestCalendarDisplaySettingsClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'guest'),
  );
}

export function createRuntimeOrganizationReadClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): OrganizationReadClient {
  return createOrganizationReadClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, resolveOrganizationReadCapability),
  );
}

export function createRuntimeDirectoryReadClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
  diagnosticObserver?: RuntimeRequestDiagnosticObserver,
  isRequestContextCurrent?: () => boolean,
): DirectoryReadClient {
  return createDirectoryReadClient(
    createRuntimeWxJsonTransport(
      getAccessToken,
      authentication,
      'organization',
      diagnosticObserver,
      isRequestContextCurrent,
    ),
  );
}

function assertRequestContextCurrent(isCurrent?: () => boolean): void {
  if (isCurrent?.() === false) {
    throw Object.assign(new Error(), { code: 'RUNTIME_REQUEST_CONTEXT_INVALIDATED' });
  }
}

export function createRuntimeOrganizationWriteClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): OrganizationWriteClient {
  return createOrganizationWriteClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'organization'),
  );
}

export function createRuntimeSchedulingConfigWriteClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): SchedulingConfigWriteClient {
  return createSchedulingConfigWriteClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'organization'),
  );
}

export function createRuntimeQrVisitorWriteClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): QrVisitorWriteClient {
  return createQrVisitorWriteClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'organization'),
  );
}

export function createRuntimeAccountOpenClient(
  getAccessToken: () => string | undefined,
  isCurrent: () => boolean,
) {
  // No automatic reauthentication from a nonessential statistics request.
  return createAccountOpenClient(
    createRuntimeWxJsonTransport(getAccessToken, undefined, 'core', undefined, isCurrent),
  );
}

export function createRuntimePlatformAccountClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
) {
  return createPlatformAccountClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'organization'),
  );
}

export function createRuntimePlatformIdentityWriteClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): PlatformIdentityWriteClient {
  return createPlatformIdentityWriteClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'organization'),
  );
}

export function createRuntimeVisitorAccessReadClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): VisitorAccessReadClient {
  return createVisitorAccessReadClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'insights'),
  );
}

export function createRuntimeInsightsReadClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): InsightsReadClient {
  return createInsightsReadClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'insights'),
  );
}

export function createRuntimeP9InsightsActionsClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): P9InsightsActionsClient {
  return createP9InsightsActionsClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'insights'),
  );
}

export function createRuntimeNotificationPreferencesClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): NotificationPreferencesClient {
  return createNotificationPreferencesClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, 'externalMessages'),
  );
}

export function createRuntimeWorkflowClient(
  getAccessToken: () => string | undefined,
  authentication?: RuntimeWechatRequestAuthentication,
): WorkflowClient {
  const capability = 'workflows';
  return createWorkflowClient(
    createRuntimeWxJsonTransport(getAccessToken, authentication, capability),
  );
}

function resolvePhoneConsentCapability(
  endpoint: Pick<ClientEndpoint<unknown, unknown>, 'id' | 'method'>,
  input: unknown,
): ClientCapabilityRequirement {
  if (endpoint.id === 'group-mobile-phone-consent.status' && endpoint.method === 'GET')
    return 'bypass';
  if (
    endpoint.id === 'group-mobile-phone-consent.update' &&
    endpoint.method === 'PUT' &&
    isRecord(input) &&
    isRecord(input['request']) &&
    input['request']['consented'] === false
  ) {
    return 'bypass';
  }
  return 'core';
}

function resolveOrganizationReadCapability(
  endpoint: ClientEndpoint<unknown, unknown>,
): ClientCapabilityRequirement {
  switch (endpoint.id) {
    case 'organization.catalog':
    case 'organization.contacts':
    case 'organization.groups':
    case 'organization.members':
    case 'organization.scheduling-config':
      return 'core';
    case 'organization.visitor-qr':
      return 'guest';
    default:
      return 'organization';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
