import { Alert, Button, Group, List, Paper, Stack, Text, Title } from "@mantine/core";
import { formatPermissionDate, formatPermissionInterval } from "../app";
import type { Config, Difference, ImportPreview, Permission, User } from "../app";

type Props = {
  current: Config;
  preview: ImportPreview;
  updated: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

const operation = {
  added: "Добавление",
  changed: "Изменение",
  removed: "Удаление",
};

const describeChange = <T,>(
  difference: Difference<T>,
  describeBefore: (value: T) => string,
  describeAfter: (value: T) => string,
): string => {
  switch (difference.kind) {
    case "added":
      return describeAfter(difference.after);
    case "removed":
      return describeBefore(difference.before);
    case "changed":
      return `${describeBefore(difference.before)} → ${describeAfter(difference.after)}`;
  }
};

const nameFor = (entries: { id: string; name: string }[], id: string): string => {
  const entry = entries.find((candidate) => candidate.id === id);
  return entry ? `${entry.name} (${id})` : id;
};

const describePermission = (config: Config, permission: Permission): string => {
  const { subject, serviceId, revokedAt } = permission;
  const assignee = subject.type === "group" ? config.groups : config.users;
  const label = subject.type === "group" ? "Группа" : "Сотрудник";
  const interval = formatPermissionInterval(permission, true);
  const duration = interval ? `срок ${interval}` : "бессрочно";
  const revocation = revokedAt ? `, отозвано с ${formatPermissionDate(revokedAt, true)}` : "";
  return `${label} ${nameFor(assignee, subject.id)} · ${nameFor(config.services, serviceId)} · ${duration}${revocation}`;
};

const describeUser = (config: Config, user: User): string => {
  const groups = user.groupIds.map((id) => nameFor(config.groups, id)).join(", ");
  return `${user.name} · ${groups || "без групп"}`;
};

export const ImportPreviewPanel = ({ current, preview, updated, onConfirm, onCancel }: Props) => {
  const hasPermissions = preview.permissions.length > 0 || preview.kept.length > 0;
  const hasDirectory = preview.users.length + preview.groups.length + preview.services.length > 0;

  return (
    <Paper withBorder p="sm" data-testid="import-preview">
      <Stack gap="sm">
        <Title order={3} size="h4">
          Предпросмотр импорта
        </Title>
        {updated && (
          <Alert data-testid="import-preview-updated">
            Текущая конфигурация изменилась. Предпросмотр обновлён.
          </Alert>
        )}
        {!hasPermissions && !hasDirectory && (
          <Text data-testid="import-preview-empty">Изменений нет</Text>
        )}
        {hasPermissions && (
          <List size="sm">
            {preview.permissions.map((row) => (
              <List.Item key={row.id} data-testid={`import-preview-${row.kind}-${row.id}`}>
                <strong>
                  {operation[row.kind]} {row.id}.
                </strong>{" "}
                {describeChange(
                  row,
                  (item) => describePermission(current, item),
                  (item) => describePermission(preview.config, item),
                )}
              </List.Item>
            ))}
            {preview.kept.map((permission) => (
              <List.Item key={permission.id} data-testid={`import-preview-kept-${permission.id}`}>
                <strong>Сохранён отзыв {permission.id}.</strong>{" "}
                {describePermission(preview.config, permission)}
              </List.Item>
            ))}
          </List>
        )}
        {hasDirectory && (
          <Stack gap="xs" data-testid="import-preview-directory">
            <Title order={4} size="h5">
              Изменения справочников
            </Title>
            <List size="sm">
              {preview.users.map((row) => (
                <List.Item key={`user-${row.id}`}>
                  {operation[row.kind]} сотрудника ({row.id}).{" "}
                  {describeChange(
                    row,
                    (user) => describeUser(current, user),
                    (user) => describeUser(preview.config, user),
                  )}
                </List.Item>
              ))}
              {preview.groups.map((row) => (
                <List.Item key={`group-${row.id}`}>
                  {operation[row.kind]} группы ({row.id}).{" "}
                  {describeChange(
                    row,
                    (item) => item.name,
                    (item) => item.name,
                  )}
                </List.Item>
              ))}
              {preview.services.map((row) => (
                <List.Item key={`service-${row.id}`}>
                  {operation[row.kind]} сервиса ({row.id}).{" "}
                  {describeChange(
                    row,
                    (item) => item.name,
                    (item) => item.name,
                  )}
                </List.Item>
              ))}
            </List>
          </Stack>
        )}
        <Group>
          <Button data-testid="import-confirm" onClick={onConfirm}>
            Применить импорт
          </Button>
          <Button data-testid="import-cancel" variant="default" onClick={onCancel}>
            Отменить
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
};
