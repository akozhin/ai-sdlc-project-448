import type { Config, Permission, PermissionInterval } from "./model";

export type AccessQuery = {
  userId: string;
  serviceId: string;
  /** Момент расчёта. Модуль не читает часы, время приходит от вызывающего. */
  at: Date;
};

export type AccessSource =
  | { kind: "direct"; permissionId: string }
  | { kind: "group"; permissionId: string; groupId: string };

export type AccessResult = { granted: boolean; sources: AccessSource[] };

export type PermissionStatus = "active" | "pending" | "expired" | "revoked";

export type AccessExplanationItem = {
  source: AccessSource;
  permission: Permission;
  status: PermissionStatus;
};

export type AccessAssessment = AccessResult & { explanation: AccessExplanationItem[] };

export const isWithinPermissionInterval = (
  { startsAt, expiresAt }: PermissionInterval,
  at: number,
): boolean => Date.parse(startsAt) <= at && at < Date.parse(expiresAt);

const permissionStatus = (permission: Permission, at: number): PermissionStatus => {
  if (permission.startsAt === undefined) {
    return "active";
  }
  if (at < Date.parse(permission.startsAt)) {
    return "pending";
  }
  if (permission.revokedAt !== undefined && Date.parse(permission.revokedAt) <= at) {
    return "revoked";
  }
  return at < Date.parse(permission.expiresAt) ? "active" : "expired";
};

export const evaluateAccess = (config: Config, query: AccessQuery): AccessAssessment => {
  const user = config.users.find((candidate) => candidate.id === query.userId);
  const groupIds = user?.groupIds ?? [];
  const at = query.at.getTime();
  const direct: AccessExplanationItem[] = [];
  const viaGroups: AccessExplanationItem[] = [];

  for (const permission of config.permissions) {
    if (permission.serviceId !== query.serviceId) {
      continue;
    }
    const { id, subject } = permission;
    const applies =
      subject.type === "user" ? subject.id === query.userId : groupIds.includes(subject.id);
    if (!applies) {
      continue;
    }

    const source: AccessSource =
      subject.type === "user"
        ? { kind: "direct", permissionId: id }
        : { kind: "group", permissionId: id, groupId: subject.id };
    const items = source.kind === "direct" ? direct : viaGroups;
    items.push({ source, permission, status: permissionStatus(permission, at) });
  }

  const explanation = [...direct, ...viaGroups];
  const sources = explanation
    .filter(({ status }) => status === "active")
    .map(({ source }) => source);
  return { granted: sources.length > 0, sources, explanation };
};

export const calculateAccess = (config: Config, query: AccessQuery): AccessResult => {
  const { granted, sources } = evaluateAccess(config, query);
  return { granted, sources };
};
