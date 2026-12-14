import { Container, List, NativeSelect, Paper, Stack, Text, TextInput, Title } from "@mantine/core";
import { formatPermissionDate, formatPermissionInterval, useSimulator } from "../app";
import type { AccessExplanationItem, AccessSource, Config, PermissionStatus } from "../app";
import { ConfigTransfer } from "./ConfigTransfer";
import { PermissionsPanel } from "./PermissionsPanel";

const describeSource = (source: AccessSource, config: Config): string => {
  if (source.kind === "direct") {
    return "Прямое разрешение";
  }
  const group = config.groups.find((candidate) => candidate.id === source.groupId);
  return `Группа «${group?.name ?? source.groupId}»`;
};

const statusLabels: Record<PermissionStatus, string> = {
  active: "действует",
  pending: "ещё не началось",
  expired: "истекло",
  revoked: "отозвано",
};

const describeStatus = ({ permission, status }: AccessExplanationItem): string => {
  const label = statusLabels[status];
  return status === "revoked" && permission.revokedAt !== undefined
    ? `${label} с ${formatPermissionDate(permission.revokedAt)}`
    : label;
};

export const App = () => {
  const {
    config,
    groupFilterId,
    userId,
    selectUser,
    serviceId,
    selectService,
    visibleUsers,
    selectGroup,
    evaluationTime,
    setEvaluationTime,
    checkAccess,
    grantPermission,
    removePermission,
    revokePermission,
    exportJson,
    configImport,
  } = useSimulator();

  const hasSelection = Boolean(userId && serviceId);
  const result = hasSelection ? checkAccess(userId, serviceId) : null;
  const emptyMessage = hasSelection ? "Укажите момент расчёта" : "Выберите сотрудника и сервис";

  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Title order={1}>Симулятор политик доступа</Title>
        <NativeSelect
          label="Группа"
          data-testid="group-filter"
          value={groupFilterId}
          onChange={(event) => selectGroup(event.currentTarget.value)}
          data={[
            { value: "", label: "Все группы" },
            ...config.groups.map((group) => ({ value: group.id, label: group.name })),
          ]}
        />
        <NativeSelect
          label="Сотрудник"
          data-testid="user-select"
          value={userId}
          onChange={(event) => selectUser(event.currentTarget.value)}
          data={[
            { value: "", label: "Не выбран" },
            ...visibleUsers.map((user) => ({ value: user.id, label: user.name })),
          ]}
        />
        <NativeSelect
          label="Сервис"
          data-testid="service-select"
          value={serviceId}
          onChange={(event) => selectService(event.currentTarget.value)}
          data={[
            { value: "", label: "Не выбран" },
            ...config.services.map((service) => ({ value: service.id, label: service.name })),
          ]}
        />
        <TextInput
          label="Момент расчёта"
          description="Время в часовом поясе браузера"
          type="datetime-local"
          data-testid="evaluation-time"
          value={evaluationTime}
          onChange={(event) => setEvaluationTime(event.currentTarget.value)}
        />
        <Paper withBorder p="md">
          <Text data-testid="access-result" fw={600}>
            {result === null ? emptyMessage : result.granted ? "Доступ есть" : "Доступа нет"}
          </Text>
          {result?.granted && (
            <List data-testid="access-sources" mt="sm">
              {result.sources.map((source) => (
                <List.Item key={source.permissionId} data-permission-id={source.permissionId}>
                  {describeSource(source, config)}
                </List.Item>
              ))}
            </List>
          )}
          {hasSelection && (
            <Stack data-testid="access-explanation" mt="md" gap="xs">
              <Title order={2} size="h4">
                Объяснение доступа
              </Title>
              {result === null ? (
                <Text size="sm">Укажите момент расчёта</Text>
              ) : result.explanation.length === 0 ? (
                <Text size="sm">Разрешений для этой пары нет</Text>
              ) : (
                <List size="sm">
                  {result.explanation.map((item) => {
                    const { source, permission, status } = item;
                    const interval = formatPermissionInterval(permission);
                    return (
                      <List.Item
                        key={source.permissionId}
                        data-testid={`explanation-item-${source.permissionId}`}
                        data-status={status}
                      >
                        {describeSource(source, config)} — {describeStatus(item)}
                        {interval && (
                          <Text component="span" size="sm" c="dimmed">
                            . Срок {interval}
                          </Text>
                        )}
                      </List.Item>
                    );
                  })}
                </List>
              )}
            </Stack>
          )}
        </Paper>
        <PermissionsPanel
          config={config}
          onGrant={grantPermission}
          onRemove={removePermission}
          onRevoke={revokePermission}
        />
        <ConfigTransfer config={config} exportJson={exportJson} configImport={configImport} />
      </Stack>
    </Container>
  );
};
