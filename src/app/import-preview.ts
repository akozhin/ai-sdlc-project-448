import type { Config, User } from "../domain/model";
import { preserveImportedRevocations, samePermissionGrant } from "./permissions";

type Entity = { id: string };
type Named = Entity & { name: string };

export type Difference<T> =
  | { kind: "added"; id: string; after: T }
  | { kind: "removed"; id: string; before: T }
  | { kind: "changed"; id: string; before: T; after: T };

const differences = <T extends Entity>(
  current: T[],
  next: T[],
  matches: (before: T, after: T) => boolean,
): Difference<T>[] => {
  const before = new Map(current.map((item) => [item.id, item]));
  const remaining = new Set(before.keys());
  const rows: Difference<T>[] = [];
  for (const item of next) {
    const previous = before.get(item.id);
    remaining.delete(item.id);
    if (!previous) {
      rows.push({ kind: "added", id: item.id, after: item });
    } else if (!matches(previous, item)) {
      rows.push({ kind: "changed", id: item.id, before: previous, after: item });
    }
  }
  for (const item of current) {
    if (remaining.has(item.id)) {
      rows.push({ kind: "removed", id: item.id, before: item });
    }
  }
  return rows;
};

const sameName = (before: Named, after: Named) => before.name === after.name;

const sameUser = (before: User, after: User) => {
  const previous = new Set(before.groupIds);
  const next = new Set(after.groupIds);
  return (
    sameName(before, after) &&
    previous.size === next.size &&
    [...next].every((id) => previous.has(id))
  );
};

export const buildImportPreview = (current: Config, imported: Config) => {
  const { config, preservedRevocationIds } = preserveImportedRevocations(current, imported);
  const keptIds = new Set(preservedRevocationIds);
  return {
    config,
    permissions: differences(
      current.permissions,
      config.permissions,
      (before, after) => samePermissionGrant(before, after) && before.revokedAt === after.revokedAt,
    ).filter(({ id }) => !keptIds.has(id)),
    kept: config.permissions.filter(({ id }) => keptIds.has(id)),
    users: differences(current.users, config.users, sameUser),
    groups: differences(current.groups, config.groups, sameName),
    services: differences(current.services, config.services, sameName),
  };
};

export type ImportPreview = ReturnType<typeof buildImportPreview>;
