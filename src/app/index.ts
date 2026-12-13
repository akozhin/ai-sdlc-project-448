import { useRef, useState } from "react";
import { evaluateAccess } from "../domain/access";
import type { AccessAssessment } from "../domain/access";
import type { Config, Subject } from "../domain/model";
import { exportConfig, parseConfigFile } from "./config-file";
import {
  addPermission,
  preserveImportedRevocations,
  removePermission,
  revokeTemporaryPermission,
} from "./permissions";
import type { EarlyRevokeResult } from "./permissions";
import { loadConfig, saveConfig } from "./storage";
import { formatLocalMinute, parseLocalMinute, readLocalInterval } from "./time";

export { formatPermissionDate, formatPermissionInterval } from "./time";

export type {
  AccessExplanationItem,
  AccessResult,
  AccessSource,
  PermissionStatus,
} from "../domain/access";
export type { Config, Group, Permission, Service, Subject, User } from "../domain/model";

export type GrantResult = "granted" | "exists" | "invalid-interval";
export type RevokeResult = EarlyRevokeResult["status"];
export type LocalInterval = { startsAt: string; expiresAt: string };
export type ImportResult =
  | { ok: true; preservedRevocations: number }
  | { ok: false; errors: string[] };

export type Simulator = {
  config: Config;
  groupFilterId: string;
  userId: string;
  selectUser: (userId: string) => void;
  serviceId: string;
  selectService: (serviceId: string) => void;
  visibleUsers: Config["users"];
  selectGroup: (groupId: string) => void;
  evaluationTime: string;
  setEvaluationTime: (value: string) => void;
  checkAccess: (userId: string, serviceId: string) => AccessAssessment | null;
  grantPermission: (subject: Subject, serviceId: string, interval: LocalInterval) => GrantResult;
  removePermission: (permissionId: string) => void;
  revokePermission: (permissionId: string, localMinute: string) => RevokeResult;
  /** Текст файла экспорта для текущей конфигурации. */
  exportJson: () => string;
  /** Проверяет весь файл и применяет его с учётом более ранних локальных отзывов. */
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
  // Чтение файла может завершиться после других действий пользователя.
  const currentConfig = useRef(config);
  const [evaluationTime, setEvaluationTime] = useState(() => formatLocalMinute(new Date()));
  const [selection, setSelection] = useState({ groupId: "", userId: "", serviceId: "" });

  const replace = (next: Config): void => {
    currentConfig.current = next;
    setConfig(next);
    saveConfig(window.localStorage, next);
  };

  return {
    config,
    groupFilterId: selection.groupId,
    userId: selection.userId,
    visibleUsers: usersInGroup(config, selection.groupId),
    selectGroup: (groupId) =>
      setSelection((current) => ({
        ...current,
        ...selectionForGroup(config, groupId, current.userId),
      })),
    selectUser: (userId) => setSelection((current) => ({ ...current, userId })),
    serviceId: selection.serviceId,
    selectService: (serviceId) => setSelection((current) => ({ ...current, serviceId })),
    evaluationTime,
    setEvaluationTime,
    checkAccess: (userId, serviceId) => {
      const at = parseLocalMinute(evaluationTime);
      return at ? evaluateAccess(config, { userId, serviceId, at }) : null;
    },
    grantPermission: (subject, serviceId, { startsAt, expiresAt }) => {
      const interval = readLocalInterval(startsAt, expiresAt);
      if (interval === null) {
        return "invalid-interval";
      }
      const current = currentConfig.current;
      const next = addPermission(current, subject, serviceId, interval);
      if (next === current) {
        return "exists";
      }
      replace(next);
      return "granted";
    },
    removePermission: (permissionId) =>
      replace(removePermission(currentConfig.current, permissionId)),
    revokePermission: (permissionId, localMinute) => {
      const result = revokeTemporaryPermission(
        currentConfig.current,
        permissionId,
        localMinute || evaluationTime,
      );
      if (result.status === "revoked") {
        replace(result.config);
      }
      return result.status;
    },
    exportJson: () => exportConfig(config),
    importJson: (text) => {
      const result = parseConfigFile(text);
      if (!result.ok) {
        return result;
      }
      const { config: next, preservedRevocations } = preserveImportedRevocations(
        currentConfig.current,
        result.config,
      );
      setSelection(({ groupId, userId, serviceId }) => {
        const nextGroupId = next.groups.some(({ id }) => id === groupId) ? groupId : "";
        const nextServiceId = next.services.some(({ id }) => id === serviceId) ? serviceId : "";
        return { ...selectionForGroup(next, nextGroupId, userId), serviceId: nextServiceId };
      });
      replace(next);
      return { ok: true, preservedRevocations };
    },
  };
};
