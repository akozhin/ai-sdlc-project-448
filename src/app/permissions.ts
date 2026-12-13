import { isWithinPermissionInterval } from "../domain/access";
import type { Config, Permission, PermissionInterval, Subject } from "../domain/model";
import { parseLocalMinute } from "./time";

const sameSubject = (left: Subject, right: Subject): boolean =>
  left.type === right.type && left.id === right.id;

const nextPermissionId = (config: Config): string => {
  const taken = new Set(config.permissions.map(({ id }) => id));
  let number = config.permissions.length + 1;
  while (taken.has(`p${number}`)) {
    number += 1;
  }
  return `p${number}`;
};

/** Выдаёт разрешение. Точный дубликат получателя, сервиса и интервала остаётся одной записью. */
export const addPermission = (
  config: Config,
  subject: Subject,
  serviceId: string,
  interval?: PermissionInterval,
): Config => {
  const exists = config.permissions.some(
    (permission) =>
      sameSubject(permission.subject, subject) &&
      permission.serviceId === serviceId &&
      permission.startsAt === interval?.startsAt &&
      permission.expiresAt === interval?.expiresAt,
  );
  if (exists) {
    return config;
  }
  const permission: Permission = {
    id: nextPermissionId(config),
    subject: { ...subject },
    serviceId,
  };
  return {
    ...config,
    permissions: [...config.permissions, interval ? { ...permission, ...interval } : permission],
  };
};

/** Снимает ровно одно разрешение по идентификатору. Остальные источники доступа не трогает. */
export const removePermission = (config: Config, permissionId: string): Config => ({
  ...config,
  permissions: config.permissions.filter(({ id }) => id !== permissionId),
});

export type EarlyRevokeResult =
  | { status: "revoked"; config: Config }
  | { status: "not-temporary" | "already-revoked" | "outside-interval" | "invalid-time" };

export const revokeTemporaryPermission = (
  config: Config,
  permissionId: string,
  localMinute: string,
): EarlyRevokeResult => {
  const permission = config.permissions.find(({ id }) => id === permissionId);
  if (!permission || permission.startsAt === undefined) {
    return { status: "not-temporary" };
  }
  if (permission.revokedAt !== undefined) {
    return { status: "already-revoked" };
  }
  const at = parseLocalMinute(localMinute);
  if (!at) {
    return { status: "invalid-time" };
  }
  if (!isWithinPermissionInterval(permission, at.getTime())) {
    return { status: "outside-interval" };
  }

  return {
    status: "revoked",
    config: {
      ...config,
      permissions: config.permissions.map((item) =>
        item === permission ? { ...permission, revokedAt: at.toISOString() } : item,
      ),
    },
  };
};
