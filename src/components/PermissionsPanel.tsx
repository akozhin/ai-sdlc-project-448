import { Button, Group, NativeSelect, Paper, Stack, Text, TextInput, Title } from "@mantine/core";
import { useState } from "react";
import { formatPermissionDate, formatPermissionInterval, hasPermissionSubject } from "../app";
import type { Config, GrantResult, LocalInterval, Permission, RevokeResult, Subject } from "../app";

type Props = {
  config: Config;
  onGrant: (subject: Subject, serviceId: string, interval: LocalInterval) => GrantResult;
  onRemove: (permissionId: string) => void;
  onRevoke: (permissionId: string, localMinute: string) => RevokeResult;
};

const subjectName = (subject: Subject, config: Config): string => {
  if (subject.type === "user") {
    return config.users.find(({ id }) => id === subject.id)?.name ?? subject.id;
  }
  const name = config.groups.find(({ id }) => id === subject.id)?.name ?? subject.id;
  return `Группа «${name}»`;
};

const describePermission = (permission: Permission, config: Config): string => {
  const service = config.services.find(({ id }) => id === permission.serviceId);
  const label = `${subjectName(permission.subject, config)}: ${service?.name ?? permission.serviceId}`;
  const interval = formatPermissionInterval(permission);
  return interval ? `${label} (${interval})` : label;
};

const toSubject = (value: string): Subject | null => {
  const separator = value.indexOf(":");
  const type = value.slice(0, separator);
  const id = value.slice(separator + 1);
  return (type === "user" || type === "group") && id ? { type, id } : null;
};

const grantMessages: Record<GrantResult, string> = {
  granted: "Разрешение выдано",
  exists: "Это разрешение уже выдано",
  "invalid-target": "Выберите получателя и сервис из текущей конфигурации.",
  "invalid-interval": "Проверьте срок разрешения. Укажите обе даты и окончание позже начала.",
};

const revokeMessages: Record<RevokeResult, string> = {
  revoked: "Разрешение отозвано",
  "already-revoked": "Разрешение уже отозвано",
  "not-temporary": "Можно отозвать только временное разрешение",
  "outside-interval": "Момент отзыва должен быть в пределах срока",
  "invalid-time": "Укажите момент отзыва",
};

export const PermissionsPanel = ({ config, onGrant, onRemove, onRevoke }: Props) => {
  const [subjectValue, setSubjectValue] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [revokedAt, setRevokedAt] = useState("");
  const [message, setMessage] = useState("");

  const subject = toSubject(subjectValue);
  const validSubject = subject !== null && hasPermissionSubject(config, subject);
  const validService = config.services.some(({ id }) => id === serviceId);
  if (subjectValue && !validSubject) {
    setSubjectValue("");
  }
  if (serviceId && !validService) {
    setServiceId("");
  }

  const grant = () => {
    if (!subject || !validSubject || !validService) {
      return;
    }
    setMessage(grantMessages[onGrant(subject, serviceId, { startsAt, expiresAt })]);
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={2} size="h3">
          Разрешения
        </Title>
        <Text size="sm" c="dimmed">
          Сроки указаны в часовом поясе браузера
        </Text>
        <TextInput
          label="Момент отзыва"
          description="Если поле пустое, используется момент расчёта"
          type="datetime-local"
          data-testid="permission-revoked-at"
          value={revokedAt}
          onChange={(event) => setRevokedAt(event.currentTarget.value)}
        />
        {config.permissions.map((permission) => (
          <Group
            key={permission.id}
            justify="space-between"
            data-testid={`permission-item-${permission.id}`}
          >
            <Stack gap={0}>
              <Text>{describePermission(permission, config)}</Text>
              {permission.revokedAt !== undefined && (
                <Text size="sm" c="dimmed">
                  Отозвано с {formatPermissionDate(permission.revokedAt)}
                </Text>
              )}
            </Stack>
            <Group gap="xs">
              {permission.startsAt !== undefined && permission.revokedAt === undefined && (
                <Button
                  variant="default"
                  size="xs"
                  data-testid={`permission-revoke-${permission.id}`}
                  onClick={() => setMessage(revokeMessages[onRevoke(permission.id, revokedAt)])}
                >
                  Отозвать
                </Button>
              )}
              <Button
                variant="default"
                size="xs"
                data-testid={`permission-remove-${permission.id}`}
                onClick={() => onRemove(permission.id)}
              >
                Удалить
              </Button>
            </Group>
          </Group>
        ))}
        <Group align="flex-end">
          <NativeSelect
            label="Кому выдать"
            data-testid="permission-subject-select"
            value={subjectValue}
            onChange={(event) => setSubjectValue(event.currentTarget.value)}
            data={[
              { value: "", label: "Не выбрано" },
              ...config.users.map((user) => ({ value: `user:${user.id}`, label: user.name })),
              ...config.groups.map((group) => ({
                value: `group:${group.id}`,
                label: `Группа «${group.name}»`,
              })),
            ]}
          />
          <NativeSelect
            label="К какому сервису"
            data-testid="permission-service-select"
            value={serviceId}
            onChange={(event) => setServiceId(event.currentTarget.value)}
            data={[
              { value: "", label: "Не выбран" },
              ...config.services.map((service) => ({ value: service.id, label: service.name })),
            ]}
          />
          <TextInput
            label="Начало доступа"
            type="datetime-local"
            data-testid="permission-starts-at"
            value={startsAt}
            onChange={(event) => setStartsAt(event.currentTarget.value)}
          />
          <TextInput
            label="Окончание доступа"
            type="datetime-local"
            data-testid="permission-expires-at"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.currentTarget.value)}
          />
          <Button
            data-testid="permission-add"
            disabled={!validSubject || !validService}
            onClick={grant}
          >
            Выдать
          </Button>
        </Group>
        {message && <Text data-testid="permission-message">{message}</Text>}
      </Stack>
    </Paper>
  );
};
