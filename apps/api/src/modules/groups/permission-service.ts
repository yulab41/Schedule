import type { SchedulePublishMode } from '@schedule/contracts';
import type { DatabaseTransaction } from '@schedule/database';
import { groupMemberships, groups, userProfiles, users } from '@schedule/database';
import { and, eq, isNull } from 'drizzle-orm';

import type { AuthenticatedIdentity } from '../../adapters/auth/auth-port.js';
import { ApiError } from '../../plugins/error-handler.js';
import { listLinkedGuestGroups } from './linked-guest-access.js';

export type GroupPermission =
  | 'deleteGroup'
  | 'manageDutyAdjustments'
  | 'manageAdministrators'
  | 'manageContacts'
  | 'manageLeaves'
  | 'manageMembers'
  | 'manageNotifications'
  | 'manageRoster'
  | 'manageScheduleConfiguration'
  | 'manageSwaps'
  | 'regenerateVisitorKey'
  | 'restoreGroup'
  | 'transferOwnership'
  | 'updateGroupName'
  | 'viewContacts'
  | 'viewDirectory'
  | 'viewGuestCalendar'
  | 'viewGroupQr'
  | 'viewMembers'
  | 'viewVisitorAccessLogs'
  | 'viewScheduleConfiguration';

export interface ActiveGroupUser {
  readonly id: string;
  readonly isDeveloperAdmin: boolean;
  readonly realName: string;
}

export interface ActiveGroup {
  readonly dutyAdjustmentApprovalRequired: boolean;
  readonly id: string;
  readonly name: string;
  readonly ownerUserId: string;
  readonly rulesVersion: number;
  readonly schedulePublishMode: SchedulePublishMode;
  readonly swapApprovalRequired: boolean;
  readonly version: number;
}

export interface ActiveGroupMembership {
  readonly autoAcceptSwaps: boolean;
  readonly id: string;
  readonly isDeveloperAdmin: boolean;
  readonly role: 'administrator' | 'guest' | 'member' | 'owner';
  readonly userId: string;
  readonly version: number;
}

export interface GroupAuthorization {
  readonly group: ActiveGroup;
  readonly membership: ActiveGroupMembership;
  readonly user: ActiveGroupUser;
  readonly canManageExternalDuty?: true;
}

export function canViewAdministratorDirectoryEntries({
  user,
  membership,
}: GroupAuthorization): boolean {
  return (
    user.isDeveloperAdmin || membership.role === 'owner' || membership.role === 'administrator'
  );
}

const permissionsByRole: Readonly<
  Record<ActiveGroupMembership['role'], readonly GroupPermission[]>
> = {
  administrator: [
    'manageContacts',
    'manageDutyAdjustments',
    'manageLeaves',
    'manageMembers',
    'manageNotifications',
    'manageRoster',
    'manageScheduleConfiguration',
    'manageSwaps',
    'viewGroupQr',
    'viewVisitorAccessLogs',
    'viewContacts',
    'viewDirectory',
    'viewMembers',
    'viewScheduleConfiguration',
  ],
  guest: ['viewGuestCalendar'],
  member: ['viewContacts', 'viewDirectory', 'viewMembers', 'viewScheduleConfiguration'],
  owner: [
    'deleteGroup',
    'manageAdministrators',
    'manageContacts',
    'manageDutyAdjustments',
    'manageLeaves',
    'manageMembers',
    'manageNotifications',
    'manageRoster',
    'manageScheduleConfiguration',
    'manageSwaps',
    'regenerateVisitorKey',
    'restoreGroup',
    'transferOwnership',
    'updateGroupName',
    'viewContacts',
    'viewDirectory',
    'viewGuestCalendar',
    'viewGroupQr',
    'viewMembers',
    'viewVisitorAccessLogs',
    'viewScheduleConfiguration',
  ],
};

export class GroupPermissionService {
  public constructor(private readonly externalDutyAdminUids?: ReadonlySet<string>) {}

  // This narrowly scoped entry point never returns a synthetic membership and
  // cannot be used by write, member-directory or configuration permissions.
  public async requireGuestCalendarAccess(
    transaction: DatabaseTransaction,
    identity: AuthenticatedIdentity,
    groupId: string,
  ): Promise<{ group: ActiveGroup; linked: boolean }> {
    const user = await this.getActiveUserForUpdate(transaction, identity, 'share');
    const group = await this.getActiveGroupForUpdate(transaction, groupId, 'share');
    const [direct] = await transaction
      .select({ id: groupMemberships.id })
      .from(groupMemberships)
      .where(
        and(
          eq(groupMemberships.groupId, group.id),
          eq(groupMemberships.userId, user.id),
          eq(groupMemberships.status, 'active'),
          isNull(groupMemberships.deletedAt),
        ),
      )
      .limit(1)
      .for('share');
    if (direct !== undefined) {
      await this.requireReadPermission(transaction, identity, group.id, 'viewGuestCalendar');
      return { group, linked: false };
    }
    if ((await listLinkedGuestGroups(transaction, identity, group.id)).length === 0) {
      throw new ApiError({
        code: 'FORBIDDEN',
        statusCode: 403,
        userMessage: '当前账号无权查看此群组排班。',
      });
    }
    return { group, linked: true };
  }

  public async requirePermission(
    transaction: DatabaseTransaction,
    identity: AuthenticatedIdentity,
    groupId: string,
    permission: GroupPermission,
    lock: 'share' | 'update' = 'update',
  ): Promise<GroupAuthorization> {
    const user = await this.getActiveUserForUpdate(transaction, identity, lock);
    const group = await this.getActiveGroupForUpdate(transaction, groupId, lock);
    const membership = await this.getActiveMembershipForUpdate(
      transaction,
      group.id,
      user.id,
      lock,
    );

    if (
      !user.isDeveloperAdmin &&
      ((membership.role === 'owner' && group.ownerUserId !== user.id) ||
        (group.ownerUserId === user.id && membership.role !== 'owner'))
    ) {
      throw new ApiError({
        code: 'CONFLICT',
        statusCode: 409,
        userMessage: '群组负责人状态已发生变化，请刷新后重试。',
      });
    }

    const canManageExternalDuty =
      membership.role === 'member' &&
      this.externalDutyAdminUids?.has(identity.cloudbaseUid) === true;
    const canReconcileWorkflow =
      canManageExternalDuty &&
      (permission === 'manageSwaps' || permission === 'manageDutyAdjustments');
    if (
      !user.isDeveloperAdmin &&
      !permissionsByRole[membership.role].includes(permission) &&
      !canReconcileWorkflow
    ) {
      throw new ApiError({
        code: 'FORBIDDEN',
        statusCode: 403,
        userMessage: '当前账号无权执行此群组操作。',
      });
    }

    return {
      group,
      membership,
      user,
      ...(canManageExternalDuty ? { canManageExternalDuty: true } : {}),
    };
  }

  // Readers share authorization locks until commit, so revocation still waits for
  // an authorized read to finish. Mutations retain the exclusive default above.
  public requireReadPermission(
    transaction: DatabaseTransaction,
    identity: AuthenticatedIdentity,
    groupId: string,
    permission: GroupPermission,
  ): Promise<GroupAuthorization> {
    return this.requirePermission(transaction, identity, groupId, permission, 'share');
  }

  public async getActiveMembershipForUpdate(
    transaction: DatabaseTransaction,
    groupId: string,
    userId: string,
    lock: 'share' | 'update' = 'update',
  ): Promise<ActiveGroupMembership> {
    const [membership] = await transaction
      .select({
        autoAcceptSwapsManuallySetValue: groupMemberships.autoAcceptSwapsManuallySet,
        autoAcceptSwapsValue: groupMemberships.autoAcceptSwaps,
        id: groupMemberships.id,
        role: groupMemberships.role,
        userId: groupMemberships.userId,
        version: groupMemberships.version,
      })
      .from(groupMemberships)
      .where(
        and(
          eq(groupMemberships.groupId, groupId),
          eq(groupMemberships.userId, userId),
          eq(groupMemberships.status, 'active'),
          isNull(groupMemberships.deletedAt),
        ),
      )
      .limit(1)
      .for(lock);

    if (membership === undefined) {
      throw new ApiError({
        code: 'FORBIDDEN',
        statusCode: 403,
        userMessage: '当前账号不是该群组的有效成员。',
      });
    }

    return {
      autoAcceptSwaps:
        membership.autoAcceptSwapsManuallySetValue === 1
          ? membership.autoAcceptSwapsValue === 1
          : true,
      id: membership.id,
      isDeveloperAdmin: false,
      role: membership.role,
      userId: membership.userId,
      version: membership.version,
    };
  }

  public async getActiveMemberForUpdate(
    transaction: DatabaseTransaction,
    groupId: string,
    membershipId: string,
  ): Promise<ActiveGroupMembership> {
    const [membership] = await transaction
      .select({
        autoAcceptSwapsManuallySetValue: groupMemberships.autoAcceptSwapsManuallySet,
        autoAcceptSwapsValue: groupMemberships.autoAcceptSwaps,
        id: groupMemberships.id,
        isDeveloperAdmin: users.isDeveloperAdmin,
        role: groupMemberships.role,
        userId: groupMemberships.userId,
        version: groupMemberships.version,
      })
      .from(groupMemberships)
      .innerJoin(users, eq(users.id, groupMemberships.userId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(
        and(
          eq(groupMemberships.groupId, groupId),
          eq(groupMemberships.id, membershipId),
          eq(groupMemberships.status, 'active'),
          eq(users.status, 'active'),
          isNull(groupMemberships.deletedAt),
          isNull(users.deletedAt),
          isNull(userProfiles.deletedAt),
        ),
      )
      .limit(1)
      .for('update');

    if (membership === undefined) {
      throw new ApiError({
        code: 'NOT_FOUND',
        statusCode: 404,
        userMessage: '群组成员不存在或不可用。',
      });
    }

    return {
      autoAcceptSwaps:
        membership.autoAcceptSwapsManuallySetValue === 1
          ? membership.autoAcceptSwapsValue === 1
          : true,
      id: membership.id,
      isDeveloperAdmin: membership.isDeveloperAdmin === 1,
      role: membership.role,
      userId: membership.userId,
      version: membership.version,
    };
  }

  private async getActiveUserForUpdate(
    transaction: DatabaseTransaction,
    identity: AuthenticatedIdentity,
    lock: 'share' | 'update' = 'update',
  ): Promise<ActiveGroupUser> {
    const [user] = await transaction
      .select({
        id: users.id,
        isDeveloperAdmin: users.isDeveloperAdmin,
        realName: userProfiles.realName,
        status: users.status,
      })
      .from(users)
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(
        and(
          eq(users.cloudbaseUid, identity.cloudbaseUid),
          isNull(users.deletedAt),
          isNull(userProfiles.deletedAt),
        ),
      )
      .limit(1)
      .for(lock);

    if (user === undefined) {
      throw new ApiError({
        code: 'NOT_FOUND',
        statusCode: 404,
        userMessage: '当前账号尚未完成个人资料。',
      });
    }

    if (user.status !== 'active') {
      throw new ApiError({
        code: 'FORBIDDEN',
        statusCode: 403,
        userMessage: '当前账号无法执行群组操作。',
      });
    }

    return {
      id: user.id,
      isDeveloperAdmin: user.isDeveloperAdmin === 1,
      realName: user.realName,
    };
  }

  private async getActiveGroupForUpdate(
    transaction: DatabaseTransaction,
    groupId: string,
    lock: 'share' | 'update' = 'update',
  ): Promise<ActiveGroup> {
    const [group] = await transaction
      .select({
        dutyAdjustmentApprovalRequiredValue: groups.dutyAdjustmentApprovalRequired,
        swapApprovalRequiredManuallySetValue: groups.swapApprovalRequiredManuallySet,
        swapApprovalRequiredValue: groups.swapApprovalRequired,
        id: groups.id,
        name: groups.name,
        ownerUserId: groups.ownerUserId,
        rulesVersion: groups.rulesVersion,
        schedulePublishMode: groups.schedulePublishMode,
        version: groups.version,
      })
      .from(groups)
      .where(and(eq(groups.id, groupId), isNull(groups.deletedAt)))
      .limit(1)
      .for(lock);

    if (group === undefined) {
      throw new ApiError({
        code: 'NOT_FOUND',
        statusCode: 404,
        userMessage: '群组不存在或不可用。',
      });
    }

    return {
      dutyAdjustmentApprovalRequired: group.dutyAdjustmentApprovalRequiredValue === 1,
      id: group.id,
      name: group.name,
      ownerUserId: group.ownerUserId,
      rulesVersion: group.rulesVersion,
      schedulePublishMode: group.schedulePublishMode,
      swapApprovalRequired:
        group.swapApprovalRequiredManuallySetValue === 1
          ? group.swapApprovalRequiredValue === 1
          : false,
      version: group.version,
    };
  }
}
