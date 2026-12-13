import { useState } from "react";
import { calculateAccess } from "../domain/access";
import type { AccessResult } from "../domain/access";
import type { Config, Subject } from "../domain/model";
import { exportConfig, parseConfigFile } from "./config-file";
import { addPermission, removePermission } from "./permissions";
import { loadConfig, saveConfig } from "./storage";

export type { AccessResult, AccessSource } from "../domain/access";
export type { Config, Group, Permission, Service, Subject, User } from "../domain/model";

export type GrantResult = "granted" | "exists";
export type ImportResult = { ok: true } | { ok: false; errors: string[] };

export type Simulator = {
  config: Config;
  groupFilterId: string;
  userId: string;
  selectUser: (userId: string) => void;
  visibleUsers: Config["users"];
  selectGroup: (groupId: string) => void;
  checkAccess: (userId: string, serviceId: string) => AccessResult;
  grantPermission: (subject: Subject, serviceId: string) => GrantResult;
  revokePermission: (permissionId: string) => void;
  /** Текст файла экспорта для текущей конфигурации. */
  exportJson: () => string;
  /** Проверяет файл целиком. При ошибке конфигурация не меняется, при успехе заменяется и сохраняется. */
  importJson: (text: string) => ImportResult;
};

const usersInGroup = (config: Config, groupId: string): Config["users"] =>
  groupId ? config.users.filter(({ groupIds }) => groupIds.includes(groupId)) : config.users;

const selectionForGroup = (config: Config, groupId: string, userId: string) => ({
  groupId,
  userId: usersInGroup(config, groupId).some(({ id }) => id === userId) ? userId : "",
});

// Слой приложения единственный отдаёт компонентам конфигурацию и результат расчёта и единственный
// обращается к хранилищу браузера. Момент расчёта берётся здесь, модуль расчёта часы не читает.
export const useSimulator = (): Simulator => {
  const [config, setConfig] = useState<Config>(() => loadConfig(window.localStorage));
  const [selection, setSelection] = useState({ groupId: "", userId: "" });

  const replace = (next: Config): void => {
    setConfig(next);
    saveConfig(window.localStorage, next);
  };

  return {
    config,
    groupFilterId: selection.groupId,
    userId: selection.userId,
    visibleUsers: usersInGroup(config, selection.groupId),
    selectGroup: (groupId) =>
      setSelection(({ userId }) => selectionForGroup(config, groupId, userId)),
    selectUser: (userId) => setSelection((current) => ({ ...current, userId })),
    checkAccess: (userId, serviceId) =>
      calculateAccess(config, { userId, serviceId, at: new Date() }),
    grantPermission: (subject, serviceId) => {
      const next = addPermission(config, subject, serviceId);
      if (next === config) {
        return "exists";
      }
      replace(next);
      return "granted";
    },
    revokePermission: (permissionId) => replace(removePermission(config, permissionId)),
    exportJson: () => exportConfig(config),
    importJson: (text) => {
      const result = parseConfigFile(text);
      if (!result.ok) {
        return result;
      }
      const next = result.config;
      setSelection(({ groupId, userId }) => {
        const nextGroupId = next.groups.some(({ id }) => id === groupId) ? groupId : "";
        return selectionForGroup(next, nextGroupId, userId);
      });
      replace(next);
      return { ok: true };
    },
  };
};
