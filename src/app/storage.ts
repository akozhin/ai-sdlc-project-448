import type { Config } from "../domain/model";
import { exportConfig, parseConfigFile } from "./config-file";
import { seedConfig } from "./seed";

export const STORAGE_KEY = "access-policy-simulator:config";

/** Читает сохранённую конфигурацию. Пусто, повреждено или нарушает целостность: учебные данные. */
export const loadConfig = (storage: Storage): Config => {
  try {
    const saved = storage.getItem(STORAGE_KEY);
    if (saved === null) {
      return seedConfig;
    }
    const result = parseConfigFile(saved);
    return result.ok ? result.config : seedConfig;
  } catch {
    return seedConfig;
  }
};

export const saveConfig = (storage: Storage, config: Config): void => {
  try {
    storage.setItem(STORAGE_KEY, exportConfig(config));
  } catch {
    // Хранилище может быть закрыто или переполнено. Работа в текущей вкладке продолжается.
  }
};

const PREVIEW_SELECTION_KEY = "access-policy-simulator:preview-selection";

export type PreviewSelection = {
  groupId: string;
  userId: string;
  serviceId: string;
  evaluationTime: string;
};

export const loadPreviewSelection = (): PreviewSelection | null => {
  try {
    const saved = window.sessionStorage.getItem(PREVIEW_SELECTION_KEY);
    if (saved === null) {
      return null;
    }
    const { groupId, userId, serviceId, evaluationTime } = JSON.parse(saved);
    return typeof groupId === "string" &&
      typeof userId === "string" &&
      typeof serviceId === "string" &&
      typeof evaluationTime === "string"
      ? { groupId, userId, serviceId, evaluationTime }
      : null;
  } catch {
    return null;
  }
};

export const savePreviewSelection = (selection: PreviewSelection | null): void => {
  try {
    if (selection === null) {
      window.sessionStorage.removeItem(PREVIEW_SELECTION_KEY);
    } else {
      window.sessionStorage.setItem(PREVIEW_SELECTION_KEY, JSON.stringify(selection));
    }
  } catch {
    // Без хранилища вкладки импорт работает, а контекст после перезагрузки сбрасывается.
  }
};
