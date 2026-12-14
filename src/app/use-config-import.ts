import { useMemo, useRef, useState } from "react";
import type { Config } from "../domain/model";
import { parseConfigFile } from "./config-file";
import { buildImportPreview } from "./import-preview";
import type { ImportPreview } from "./import-preview";

type FileState =
  | { status: "idle" | "reading" }
  | { status: "preview"; request: number; file: Config; base: Config }
  | { status: "applied"; preservedRevocations: number }
  | { status: "error"; errors: string[] };

type ImportView =
  | Exclude<FileState, { status: "preview" }>
  | { status: "preview"; preview: ImportPreview; updated: boolean };

export type ConfigImport = {
  view: ImportView;
  chooseFile: (file: File) => Promise<void>;
  confirm: () => void;
  cancel: () => void;
};

export const useConfigImport = (
  config: Config,
  currentConfig: { current: Config },
  apply: (next: Config) => void,
): ConfigImport => {
  const [state, setState] = useState<FileState>({ status: "idle" });
  const sequence = useRef(0);
  const view = useMemo<ImportView>(
    () =>
      state.status === "preview"
        ? {
            status: "preview",
            preview: buildImportPreview(config, state.file),
            updated: state.base !== config,
          }
        : state,
    [config, state],
  );

  return {
    view,
    chooseFile: async (file) => {
      const request = ++sequence.current;
      setState({ status: "reading" });

      let text: string;
      try {
        text = await file.text();
      } catch {
        if (request === sequence.current) {
          setState({ status: "error", errors: ["Не удалось прочитать файл"] });
        }
        return;
      }
      if (request !== sequence.current) {
        return;
      }

      const result = parseConfigFile(text);
      setState(
        result.ok
          ? { status: "preview", request, file: result.config, base: currentConfig.current }
          : { status: "error", errors: result.errors },
      );
    },
    confirm: () => {
      // Завершаем только тот результат, который увидел оператор.
      if (
        state.status !== "preview" ||
        view.status !== "preview" ||
        state.request !== sequence.current ||
        config !== currentConfig.current
      ) {
        return;
      }
      sequence.current += 1;
      apply(view.preview.config);
      setState({ status: "applied", preservedRevocations: view.preview.kept.length });
    },
    cancel: () => {
      sequence.current += 1;
      setState({ status: "idle" });
    },
  };
};
