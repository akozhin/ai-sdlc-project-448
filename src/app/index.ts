import { useEffect, useRef, useState } from "react";
import { evaluateAccess } from "../domain/access";
import type { AccessAssessment } from "../domain/access";
import type { Config, Subject } from "../domain/model";
import { exportConfig } from "./config-file";
import {
  addPermission,
  hasPermissionSubject,
  removePermission,
  revokeTemporaryPermission,
} from "./permissions";
import type { EarlyRevokeResult } from "./permissions";
import { loadConfig, loadPreviewSelection, saveConfig, savePreviewSelection } from "./storage";
import { formatLocalMinute, parseLocalMinute, readLocalInterval } from "./time";

import { useConfigImport } from "./use-config-import";
export { hasPermissionSubject } from "./permissions";
export { formatPermissionDate, formatPermissionInterval } from "./time";

export type {
  AccessExplanationItem,
  AccessResult,
  AccessSource,
  PermissionStatus,
} from "../domain/access";
export type { Config, Group, Permission, Service, Subject, User } from "../domain/model";

export type GrantResult = "granted" | "exists" | "invalid-interval" | "invalid-target";

export type Difference<T> =
  | { kind: "added"; id: string; after: T }
  | { kind: "removed"; id: string; before: T }
  | { kind: "changed"; id: string; before: T; after: T };

export type ImportPreview = {
  config: Config;
  permissions: Difference<Config["permissions"][number]>[];
  kept: Config["permissions"];
  users: Difference<Config["users"][number]>[];
  groups: Difference<Config["groups"][number]>[];
  services: Difference<Config["services"][number]>[];
};

type ImportView =
  | { status: "idle" | "reading" }
  | { status: "preview"; preview: ImportPreview; updated: boolean }
  | { status: "error"; errors: string[] }
  | { status: "applied"; preservedRevocations: number };

export type ConfigImport = {
  view: ImportView;
  chooseFile: (file: File) => Promise<void>;
  confirm: () => void;
  cancel: () => void;
};
export type RevokeResult = EarlyRevokeResult["status"];
export type LocalInterval = { startsAt: string; expiresAt: string };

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
  configImport: ConfigImport;
};

const usersInGroup = (config: Config, groupId: string): Config["users"] =>
  groupId ? config.users.filter(({ groupIds }) => groupIds.includes(groupId)) : config.users;

const selectionForGroup = (config: Config, groupId: string, userId: string) => ({
  groupId,
  userId: usersInGroup(config, groupId).some(({ id }) => id === userId) ? userId : "",
});

type Selection = { groupId: string; userId: string; serviceId: string };

const validSelection = (config: Config, { groupId, userId, serviceId }: Selection): Selection => ({
  ...selectionForGroup(
    config,
    config.groups.some(({ id }) => id === groupId) ? groupId : "",
    userId,
  ),
  serviceId: config.services.some(({ id }) => id === serviceId) ? serviceId : "",
});

// Слой приложения единственный отдаёт компонентам конфигурацию и результат расчёта и единственный
// обращается к хранилищу браузера. Момент расчёта берётся здесь, модуль расчёта часы не читает.
export const useSimulator = (): Simulator => {
  const [config, setConfig] = useState<Config>(() => loadConfig(window.localStorage));
  // Чтение файла может завершиться после других действий пользователя.
  const currentConfig = useRef(config);
  const [restored] = useState(loadPreviewSelection);
  const [evaluationTime, setEvaluationTime] = useState(() => {
    const minute = restored?.evaluationTime;
    return minute === "" || (minute !== undefined && parseLocalMinute(minute))
      ? minute
      : formatLocalMinute(new Date());
  });
  const [selection, setSelection] = useState(() =>
    restored ? validSelection(config, restored) : { groupId: "", userId: "", serviceId: "" },
  );

  const replace = (next: Config): void => {
    currentConfig.current = next;
    setConfig(next);
    saveConfig(window.localStorage, next);
  };

  const configImport = useConfigImport(config, currentConfig, (next) => {
    setSelection((selected) => validSelection(next, selected));
    replace(next);
  });
  const previewOpen = configImport.view.status === "preview";
  useEffect(() => {
    savePreviewSelection(previewOpen ? { ...selection, evaluationTime } : null);
  }, [previewOpen, selection, evaluationTime]);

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
      if (
        !hasPermissionSubject(current, subject) ||
        !current.services.some(({ id }) => id === serviceId)
      ) {
        return "invalid-target";
      }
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
    configImport,
  };
};
