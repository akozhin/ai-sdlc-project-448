import { Alert, Button, Group, List, Paper, Stack, Text, Title } from "@mantine/core";
import type { Config, ConfigImport } from "../app";
import { ImportPreviewPanel } from "./ImportPreviewPanel";

type Props = {
  config: Config;
  exportJson: () => string;
  configImport: ConfigImport;
};

export const ConfigTransfer = ({ config, exportJson, configImport }: Props) => {
  const { view, chooseFile, confirm, cancel } = configImport;

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={2} size="h3">
          Конфигурация
        </Title>
        <Group>
          <Button
            component="a"
            variant="default"
            data-testid="export-link"
            download="access-policy-config.json"
            href={`data:application/json;charset=utf-8,${encodeURIComponent(exportJson())}`}
          >
            Экспортировать
          </Button>
          <input
            type="file"
            accept=".json,application/json"
            aria-label="Импортировать конфигурацию"
            data-testid="import-input"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) {
                void chooseFile(file);
              }
              event.currentTarget.value = "";
            }}
          />
        </Group>
        {view.status === "preview" && (
          <ImportPreviewPanel
            current={config}
            preview={view.preview}
            updated={view.updated}
            onConfirm={confirm}
            onCancel={cancel}
          />
        )}
        {view.status === "applied" && (
          <Text data-testid="import-status">
            Конфигурация заменена
            {view.preservedRevocations > 0 &&
              `. Сохранено локальных отзывов: ${view.preservedRevocations}`}
          </Text>
        )}
        {view.status === "error" && (
          <Alert
            color="red"
            title="Файл не принят, конфигурация осталась прежней"
            data-testid="import-error"
          >
            <List>
              {view.errors.map((error) => (
                <List.Item key={error}>{error}</List.Item>
              ))}
            </List>
          </Alert>
        )}
      </Stack>
    </Paper>
  );
};
