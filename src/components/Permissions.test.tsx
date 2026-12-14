import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Config } from "../app";
import { exportConfig } from "../app/config-file";
import { seedConfig } from "../app/seed";
import { STORAGE_KEY } from "../app/storage";
import { App } from "./App";

const renderApp = () =>
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

const pickAccess = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

const upload = async (text: string) => {
  const file = new File([text], "config.json", { type: "application/json" });
  const events = userEvent.setup();
  await events.upload(screen.getByTestId("import-input"), file);
  const result = await screen.findByTestId(/^(import-preview|import-error)$/);
  if (result.dataset.testid === "import-preview") {
    await events.click(within(result).getByTestId("import-confirm"));
  }
};

const exportText = () => {
  const { href } = screen.getByTestId<HTMLAnchorElement>("export-link");
  return decodeURIComponent(href.slice(href.indexOf(",") + 1));
};

it("сохраняет отказ Вере в доступе к Учёту после импорта файла до отзыва", async () => {
  const first = renderApp();
  const events = userEvent.setup();
  const setTime = (field: string, time: string) =>
    fireEvent.change(screen.getByTestId(field), {
      target: { value: `2026-03-01T${time}` },
    });

  await pickAccess("Вера Лисицына", "Учёт");
  setTime("evaluation-time", "16:00");
  const subject = screen.getByTestId("permission-subject-select");
  await events.selectOptions(
    subject,
    within(subject).getByRole("option", { name: /Вера Лисицына/ }),
  );
  await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
  setTime("permission-starts-at", "09:00");
  setTime("permission-expires-at", "18:00");
  await events.click(screen.getByTestId("permission-add"));
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");

  const saved = exportText();
  setTime("permission-revoked-at", "15:00");
  await events.click(screen.getByTestId("permission-revoke-p6"));
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  await upload(saved);
  expect((await screen.findByTestId("import-status")).textContent).toBe(
    "Конфигурация заменена. Сохранено локальных отзывов: 1",
  );
  expect(screen.getByTestId("user-select")).toHaveDisplayValue("Вера Лисицына");
  expect(screen.getByTestId("service-select")).toHaveDisplayValue("Учёт");
  expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-01T16:00");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  const exported = exportText();
  const { startsAt, expiresAt } = JSON.parse(saved).permissions[5];
  expect(JSON.parse(exported).permissions[5]).toMatchObject({
    startsAt,
    expiresAt,
    revokedAt: new Date(2026, 2, 1, 15).toISOString(),
  });
  expect(localStorage.getItem(STORAGE_KEY)).toBe(exported);
  first.unmount();
  renderApp();
  expect(exportText()).toBe(exported);
  await pickAccess("Вера Лисицына", "Учёт");
  setTime("evaluation-time", "16:00");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  await userEvent.setup().click(screen.getByTestId("permission-remove-p6"));
  await upload(saved);
  expect((await screen.findByTestId("import-status")).textContent).toBe("Конфигурация заменена");
  expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "active");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  expect(screen.getByTestId("access-sources").querySelector("li")).toHaveAttribute(
    "data-permission-id",
    "p6",
  );
  expect(exportText()).toBe(saved);
  expect(JSON.parse(exportText()).permissions[5]).not.toHaveProperty("revokedAt");
});

describe("редактирование разрешений", () => {
  it("показывает все разрешения конфигурации", () => {
    renderApp();

    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Борис Каримов");
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Репозиторий");
  });

  it("добавляет разрешение, и расчёт сразу его учитывает", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Вера Лисицына");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));
    await pickAccess("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });

  it("сообщает о повторной выдаче и не создаёт дубль", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Анна Белова");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));

    expect(screen.getByTestId("permission-message")).toHaveTextContent("уже выдано");
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
  });

  it("отзыв одного разрешения сохраняет независимый источник доступа", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p1"));
    await pickAccess("Анна Белова", "Учёт");

    expect(screen.queryByTestId("permission-item-p1")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
    expect(screen.getByTestId("access-sources")).not.toHaveTextContent("Прямое разрешение");
  });

  it("изменения переживают перезагрузку страницы", async () => {
    const first = renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p3"));
    first.unmount();
    renderApp();

    expect(screen.queryByTestId("permission-item-p3")).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(4);
  });
});

describe("импорт конфигурации", () => {
  const imported = {
    ...seedConfig,
    permissions: [seedConfig.permissions[4]],
  };

  it("заменяет конфигурацию целиком и сохраняет её в браузере", async () => {
    renderApp();
    await upload(exportConfig(imported));
    const status = await screen.findByTestId("import-status");
    expect(status).toBeVisible();
    expect(status.textContent).toBe("Конфигурация заменена");

    const items = screen.getAllByTestId(/^permission-item-/);
    expect(items).toHaveLength(1);
    expect(within(items[0]).getByText(/Поддержка/)).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportConfig(imported));
  });

  it("отвергает некорректный файл, показывает причину и не меняет конфигурацию", async () => {
    renderApp();
    const before = exportText();
    const broken = JSON.parse(before);
    broken.permissions[0].serviceId = "vault";
    await upload(JSON.stringify(broken));

    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "permissions[0]: нет сервиса «vault»",
    );
    expect(screen.getAllByTestId(/^permission-item-/).map((item) => item.dataset.testid)).toEqual(
      seedConfig.permissions.map(({ id }) => `permission-item-${id}`),
    );
    expect(exportText()).toBe(before);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("принимает файл версии 1 без границ и сохраняет старый доступ для разных дат", async () => {
    renderApp();
    const legacy = { ...seedConfig, permissions: [seedConfig.permissions[2]] };
    await upload(JSON.stringify({ version: 1, ...legacy }));
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");

    await pickAccess("Борис Каримов", "Репозиторий");
    for (const value of ["2024-01-01T09:00", "2030-01-01T09:00"]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    }
  });

  it("ошибка границ в файле сохраняет ранее записанную конфигурацию", async () => {
    renderApp();
    await upload(exportConfig(imported));
    await screen.findByTestId("import-status");
    const previous = localStorage.getItem(STORAGE_KEY);
    expect(previous).toBe(exportConfig(imported));
    const before = exportText();
    const start = "2026-03-01T06:00:00.000Z";
    for (const interval of [
      { startsAt: start },
      { startsAt: "2026-02-31T06:00:00.000Z", expiresAt: "2026-03-01T16:00:00.000Z" },
      { startsAt: start, expiresAt: start },
      { startsAt: start, expiresAt: "2026-03-01T05:00:00.000Z" },
    ]) {
      const broken = {
        ...seedConfig,
        permissions: [{ ...seedConfig.permissions[0], ...interval }],
      };
      await upload(JSON.stringify({ version: 1, ...broken }));
      expect(await screen.findByTestId("import-error")).toHaveTextContent("permissions[0]");
      expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(1);
      expect(screen.getByTestId("permission-item-p5")).toHaveTextContent("Поддержка");
      expect(exportText()).toBe(before);
      expect(localStorage.getItem(STORAGE_KEY)).toBe(previous);
    }
  });

  it("после ошибки следующий корректный файл принимается и сообщение об ошибке уходит", async () => {
    renderApp();
    await upload("{oops");
    await screen.findByTestId("import-error");
    await upload(exportConfig(imported));

    await screen.findByTestId("import-status");
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
    expect(exportText()).toBe(exportConfig(imported));
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportConfig(imported));
  });
});

describe("экспорт конфигурации", () => {
  it("отдаёт текущую конфигурацию для скачивания в формате файла импорта", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p5"));

    const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
    const expected = {
      ...seedConfig,
      permissions: seedConfig.permissions.slice(0, 4),
    };
    expect(decodeURIComponent(href)).toBe(
      `data:application/json;charset=utf-8,${exportConfig(expected)}`,
    );
    expect(screen.getByTestId("export-link")).toHaveAttribute(
      "download",
      "access-policy-config.json",
    );
  });
});

describe("временная выдача через экран", () => {
  const startsAt = "2026-03-01T09:00";
  const expiresAt = "2026-03-01T18:00";

  const setTime = (testId: string, value: string) =>
    fireEvent.change(screen.getByTestId(testId), { target: { value } });

  const setInterval = (start: string, end: string) => {
    setTime("permission-starts-at", start);
    setTime("permission-expires-at", end);
  };

  const selectGrant = async (subject: string, service: string) => {
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), subject);
    await events.selectOptions(screen.getByTestId("permission-service-select"), service);
    return events;
  };

  it("выдаёт доступ и пересчитывает прямой источник при смене момента", async () => {
    renderApp();
    const events = await selectGrant("Вера Лисицына", "Учёт");
    setInterval(startsAt, expiresAt);
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    expect(screen.getByTestId("permission-item-p6")).toHaveTextContent(
      "2026-03-01 09:00 — 2026-03-01 18:00",
    );
    expect(screen.getByText("Сроки указаны в часовом поясе браузера")).toBeVisible();

    await pickAccess("Вера Лисицына", "Учёт");
    for (const { minute, answer, source } of [
      { minute: "2026-03-01T08:59", answer: "Доступа нет", source: null },
      { minute: startsAt, answer: "Доступ есть", source: "Прямое разрешение" },
      { minute: "2026-03-01T17:59", answer: "Доступ есть", source: "Прямое разрешение" },
      { minute: expiresAt, answer: "Доступа нет", source: null },
    ]) {
      setTime("evaluation-time", minute);
      expect(screen.getByTestId("access-result")).toHaveTextContent(answer);
      expect(screen.queryByTestId("access-sources")?.textContent ?? null).toBe(source);
    }
  });

  it("выдаёт временное разрешение группе и показывает её источником", async () => {
    renderApp();
    const events = await selectGrant("Группа «Поддержка»", "Учёт");
    setInterval(startsAt, expiresAt);
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");

    await pickAccess("Борис Каримов", "Учёт");
    setTime("evaluation-time", startsAt);
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Поддержка»");
    setTime("evaluation-time", expiresAt);
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("берёт начальную минуту из браузера и обрабатывает очистку поля", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 2, 1, 9, 0, 37));
      renderApp();
      const time = screen.getByTestId("evaluation-time");
      expect(time).toHaveAttribute("type", "datetime-local");
      expect(time).toHaveValue(startsAt);
      await pickAccess("Борис Каримов", "Репозиторий");
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      setTime("evaluation-time", "");
      expect(screen.getByTestId("access-result")).toHaveTextContent("Укажите момент расчёта");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("выдаёт постоянное разрешение при обеих пустых датах", async () => {
    renderApp();
    const events = await selectGrant("Вера Лисицына", "Учёт");
    expect(screen.getByTestId("permission-starts-at")).toHaveValue("");
    expect(screen.getByTestId("permission-expires-at")).toHaveValue("");
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");

    await pickAccess("Вера Лисицына", "Учёт");
    setTime("evaluation-time", startsAt);
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    setTime("evaluation-time", expiresAt);
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });

  it("выдаёт временное рядом с постоянным и отличает точный дубль", async () => {
    renderApp();
    const events = await selectGrant("Борис Каримов", "Репозиторий");
    setInterval(startsAt, expiresAt);
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Это разрешение уже выдано");
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(6);

    await pickAccess("Борис Каримов", "Репозиторий");
    setTime("evaluation-time", startsAt);
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
    setTime("evaluation-time", expiresAt);
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
  });

  it.each([
    [startsAt, ""],
    ["", expiresAt],
    [startsAt, startsAt],
    [expiresAt, startsAt],
  ])("отклоняет выдачу с границами %s и %s", async (start, end) => {
    renderApp();
    const events = await selectGrant("Вера Лисицына", "Учёт");
    setInterval(start, end);
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent("Проверьте срок разрешения");
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(5);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});

describe("досрочный отзыв через экран", () => {
  const startsAt = "2026-03-01T09:00";
  const expiresAt = "2026-03-01T18:00";
  const revokeAt = "2026-03-01T15:00";
  const beforeRevoke = "2026-03-01T14:59";
  const afterRevoke = "2026-03-01T15:01";
  const setTime = (testId: string, value: string) =>
    fireEvent.change(screen.getByTestId(testId), { target: { value } });
  const grant = async (subject: string, start = startsAt) => {
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), subject);
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    setTime("permission-starts-at", start);
    setTime("permission-expires-at", expiresAt);
    await events.click(screen.getByTestId("permission-add"));
  };

  it("использует выбранную минуту, сохраняет строку и пересчитывает прямой источник", async () => {
    renderApp();
    expect(screen.queryByTestId("permission-revoke-p1")).not.toBeInTheDocument();
    await grant("Вера Лисицына");
    await pickAccess("Вера Лисицына", "Учёт");
    setTime("evaluation-time", "2026-03-01T20:00");
    expect(screen.getByTestId("permission-revoked-at")).toHaveAttribute("type", "datetime-local");
    setTime("permission-revoked-at", revokeAt);
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение отозвано");
    expect(screen.getByTestId("permission-item-p6")).toHaveTextContent(
      "Отозвано с 2026-03-01 15:00",
    );
    expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
    expect(screen.getByTestId("permission-remove-p6")).toBeVisible();
    expect(screen.getByText("Сроки указаны в часовом поясе браузера")).toBeVisible();
    setTime("evaluation-time", beforeRevoke);
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");

    for (const minute of [revokeAt, afterRevoke]) {
      setTime("evaluation-time", minute);
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    }
    setTime("evaluation-time", beforeRevoke);
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    await userEvent.setup().click(screen.getByTestId("permission-remove-p6"));
    expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(exportText()).toBe(exportConfig(seedConfig));
  });

  it("при пустом поле использует момент расчёта, а действующий групповой источник остаётся", async () => {
    renderApp();
    await grant("Анна Белова");
    await pickAccess("Анна Белова", "Учёт");
    await userEvent.setup().click(screen.getByTestId("permission-remove-p1"));
    setTime("evaluation-time", beforeRevoke);
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByTestId("permission-revoked-at")).toHaveValue("");
    setTime("evaluation-time", revokeAt);
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    const sources = within(screen.getByTestId("access-sources")).getAllByRole("listitem");
    expect(sources.map((source) => source.textContent)).toEqual(["Группа «Бухгалтерия»"]);
    setTime("evaluation-time", beforeRevoke);
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("отзыв выбранной записи сохраняет второе прямое временное разрешение", async () => {
    renderApp();
    await grant("Вера Лисицына");
    await grant("Вера Лисицына", "2026-03-01T11:00");
    await pickAccess("Вера Лисицына", "Учёт");
    setTime("evaluation-time", revokeAt);
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByTestId("permission-revoke-p7")).toBeVisible();
    setTime("evaluation-time", expiresAt);
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  });

  it("отзыв разрешения группы меняет результат для участника на границе", async () => {
    renderApp();
    await grant("Группа «Поддержка»");
    await pickAccess("Борис Каримов", "Учёт");
    setTime("evaluation-time", beforeRevoke);
    setTime("permission-revoked-at", revokeAt);
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Поддержка»");
    setTime("evaluation-time", revokeAt);
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it.each([
    { moment: "", assessment: "", message: "Укажите момент отзыва" },
    {
      moment: "2026-03-01T08:59",
      assessment: startsAt,
      message: "Момент отзыва должен быть в пределах срока",
    },
    {
      moment: expiresAt,
      assessment: startsAt,
      message: "Момент отзыва должен быть в пределах срока",
    },
  ])(
    "отклоняет запрос с моментом $moment, сохраняя конфигурацию",
    async ({ moment, assessment, message }) => {
      renderApp();
      await grant("Вера Лисицына");
      const previous = localStorage.getItem(STORAGE_KEY);
      setTime("evaluation-time", assessment);
      setTime("permission-revoked-at", moment);
      await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));

      expect(screen.getByTestId("permission-message")).toHaveTextContent(message);
      expect(screen.getByTestId("permission-revoke-p6")).toBeVisible();
      expect(localStorage.getItem(STORAGE_KEY)).toBe(previous);
    },
  );

  it("сохраняет отсутствие отзыва после импорта файла прежнего формата", async () => {
    renderApp();
    await grant("Вера Лисицына");
    await upload(exportConfig(seedConfig));
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.queryAllByTestId(/^permission-revoke-/)).toHaveLength(0);
    await grant("Вера Лисицына");
    expect(exportText()).not.toContain("revokedAt");
    await pickAccess("Анна Белова", "Учёт");
    for (const minute of [beforeRevoke, afterRevoke]) {
      setTime("evaluation-time", minute);
      expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
    }
  });
});

describe("перенос отозванного разрешения", () => {
  const grant = {
    id: "p6",
    subject: { type: "user" as const, id: "vera" },
    serviceId: "ledger",
    startsAt: "2026-03-06T06:00:00.000Z",
    expiresAt: "2026-03-06T15:00:00.000Z",
    revokedAt: "2026-03-06T12:00:00.000Z",
  };
  it("переносит отзыв из Москвы в Екатеринбург и сохраняет его после повторного открытия", async () => {
    const setTime = (testId: string, time: string) =>
      fireEvent.change(screen.getByTestId(testId), { target: { value: `2026-03-06T${time}` } });
    vi.stubEnv("TZ", "Europe/Moscow");
    try {
      const first = renderApp();
      const events = userEvent.setup();
      await events.selectOptions(screen.getByTestId("permission-subject-select"), "Вера Лисицына");
      await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
      setTime("permission-starts-at", "09:00");
      setTime("permission-expires-at", "18:00");
      await events.click(screen.getByTestId("permission-add"));
      setTime("permission-revoked-at", "15:00");
      await events.click(screen.getByTestId("permission-revoke-p6"));
      expect(screen.getByTestId("permission-item-p6")).toHaveTextContent(
        "Отозвано с 2026-03-06 15:00",
      );

      const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
      const text = decodeURIComponent(href.slice(href.indexOf(",") + 1));
      expect(JSON.parse(text)).toMatchObject({ version: 1 });
      expect(JSON.parse(text).permissions[5]).toEqual(grant);
      first.unmount();
      localStorage.removeItem(STORAGE_KEY);

      vi.stubEnv("TZ", "Asia/Yekaterinburg");
      const expectImportedRevocation = async () => {
        expect(screen.getByTestId("permission-item-p6")).toHaveTextContent(
          "Отозвано с 2026-03-06 17:00",
        );
        expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
        await pickAccess("Вера Лисицына", "Учёт");
        setTime("evaluation-time", "16:59");
        expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
        setTime("evaluation-time", "17:00");
        expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
        expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
      };
      const second = renderApp();
      expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
      await upload(text);
      expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
      await expectImportedRevocation();
      second.unmount();
      renderApp();
      await expectImportedRevocation();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("отклоняет весь смешанный файл при одной ошибке момента отзыва", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p5"));
    const before = localStorage.getItem(STORAGE_KEY);
    const invalid = { ...grant, id: "p7", revokedAt: grant.expiresAt };
    const mixed = { ...seedConfig, permissions: [...seedConfig.permissions, grant, invalid] };
    await upload(exportConfig(mixed));

    expect(await screen.findByTestId("import-error")).toHaveTextContent("permissions[6]");
    expect(screen.queryByTestId("permission-item-p5")).not.toBeInTheDocument();
    expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(before);
  });
});

describe("сохранение отзывов при импорте", () => {
  const utc = (hour: number) => new Date(2026, 2, 1, hour).toISOString();
  const temporary = {
    id: "p6",
    subject: { type: "user" as const, id: "vera" },
    serviceId: "ledger",
    startsAt: utc(9),
    expiresAt: utc(18),
  };
  const oldFile = {
    ...seedConfig,
    groups: [...seedConfig.groups, { id: "vera", name: "Внешние" }],
    permissions: [...seedConfig.permissions, temporary],
  };
  const withPermission = (permission: Config["permissions"][number]): Config => ({
    ...oldFile,
    permissions: [...seedConfig.permissions, permission],
  });
  const withRevocation = (hour: number | undefined) =>
    withPermission(hour === undefined ? temporary : { ...temporary, revokedAt: utc(hour) });
  const open = (configuration: Config) => {
    localStorage.setItem(STORAGE_KEY, exportConfig(configuration));
    return renderApp();
  };
  const chooseMinute = (field: string, time: string) =>
    fireEvent.change(screen.getByTestId(field), { target: { value: `2026-03-01T${time}` } });
  const status = () => screen.findByTestId("import-status");
  const originalResult = "Конфигурация заменена";
  const retainedResult = `${originalResult}. Сохранено локальных отзывов: 1`;

  it("импортирует остальные изменения файла и сохраняет действующий независимый источник", async () => {
    const relatedGroup = {
      id: "p7",
      subject: { type: "group" as const, id: "development" },
      serviceId: "ledger",
    };
    const current = withRevocation(15);
    open({ ...current, permissions: [...current.permissions, relatedGroup] });
    await pickAccess("Вера Лисицына", "Учёт");
    chooseMinute("evaluation-time", "16:00");

    const editedFile = {
      ...oldFile,
      users: oldFile.users.map((user) =>
        user.id === "vera" ? { ...user, name: "Вера из проекта" } : user,
      ),
      groups: oldFile.groups.map((group) =>
        group.id === "development" ? { ...group, name: "Проектная группа" } : group,
      ),
      permissions: [...oldFile.permissions.filter(({ id }) => id !== "p5"), relatedGroup],
    };
    await upload(exportConfig(editedFile));
    expect(await status()).toHaveTextContent(retainedResult);
    expect(screen.getByTestId("user-select")).toHaveDisplayValue("Вера из проекта");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    const sourceRows = () => within(screen.getByTestId("access-sources")).getAllByRole("listitem");
    chooseMinute("evaluation-time", "14:59");
    expect(sourceRows().map((row) => row.dataset.permissionId)).toEqual(["p6", "p7"]);
    for (const minute of ["15:00", "16:00"]) {
      chooseMinute("evaluation-time", minute);
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      const rows = sourceRows();
      expect(rows.map((row) => row.dataset.permissionId)).toEqual(["p7"]);
      expect(rows[0]).toHaveTextContent("Проектная группа");
      expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
    }
    expect(localStorage.getItem(STORAGE_KEY)).toBe(
      exportConfig({
        ...editedFile,
        permissions: editedFile.permissions.map((item) =>
          item.id === "p6" ? { ...temporary, revokedAt: utc(15) } : item,
        ),
      }),
    );
  });

  it.each([
    { local: 15, file: 16, expected: 15, copied: true },
    { local: 15, file: 14, expected: 14, copied: false },
    { local: 15, file: 15, expected: 15, copied: false },
    { local: undefined, file: 15, expected: 15, copied: false },
  ])(
    "берёт первый отзыв для локального $local и импортированного $file",
    async ({ local, file, expected, copied }) => {
      open(withRevocation(local));
      await upload(exportConfig(withRevocation(file)));

      expect((await status()).textContent).toBe(copied ? retainedResult : originalResult);
      expect(exportText()).toBe(exportConfig(withRevocation(expected)));
      expect(localStorage.getItem(STORAGE_KEY)).toBe(exportText());
      await pickAccess("Вера Лисицына", "Учёт");
      chooseMinute("evaluation-time", `${expected - 1}:59`);
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      chooseMinute("evaluation-time", `${expected}:00`);
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    },
  );

  it("считает только изменившиеся записи и повторно принимает результирующий экспорт", async () => {
    const fixture = (revocations: (number | undefined)[]): Config => ({
      ...oldFile,
      permissions: [
        ...seedConfig.permissions,
        ...revocations.map((value, index) => {
          const permission = { ...temporary, id: `p${6 + index}`, expiresAt: utc(18 + index) };
          return value === undefined ? permission : { ...permission, revokedAt: utc(value) };
        }),
      ],
    });
    const first = open(fixture([15, 15, 15, 15]));
    await upload(exportConfig(fixture([undefined, 16, 15, 14])));
    expect((await status()).textContent).toBe(`${originalResult}. Сохранено локальных отзывов: 2`);
    const result = fixture([15, 15, 15, 14]);
    const href = screen.getByTestId<HTMLAnchorElement>("export-link").href;
    const exported = decodeURIComponent(href.slice(href.indexOf(",") + 1));
    expect(exported).toBe(exportConfig(result));
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exported);

    first.unmount();
    renderApp();
    expect(screen.getByTestId("permission-item-p6")).toHaveTextContent(
      "Отозвано с 2026-03-01 15:00",
    );
    await upload(exported);
    expect((await status()).textContent).toBe(originalResult);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exported);
  });

  it.each([
    { field: "ID", change: { id: "p8" } },
    { field: "тип субъекта", change: { subject: { type: "group" as const, id: "vera" } } },
    { field: "ID субъекта", change: { subject: { type: "user" as const, id: "anna" } } },
    { field: "сервис", change: { serviceId: "repository" } },
    { field: "начало", change: { startsAt: utc(10) } },
    { field: "окончание", change: { expiresAt: utc(19) } },
  ])("берёт файл как есть, если отличается $field", async ({ change }) => {
    open(withRevocation(15));
    const other = withPermission({ ...temporary, ...change });
    await upload(exportConfig(other));
    expect((await status()).textContent).toBe(originalResult);
    expect(exportText()).toBe(exportConfig(other));
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportText());
  });

  it("сохраняет постоянную выдачу из файла без отзыва", async () => {
    open(withRevocation(15));
    const { id, subject, serviceId } = temporary;
    const permanent = withPermission({ id, subject, serviceId });
    await upload(exportConfig(permanent));
    expect((await status()).textContent).toBe(originalResult);
    expect(exportText()).toBe(exportConfig(permanent));
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportText());
  });

  it("не возвращает отсутствующую строку и не хранит отдельную историю её отзыва", async () => {
    open(withRevocation(15));
    await upload(exportConfig(seedConfig));
    expect((await status()).textContent).toBe(originalResult);
    expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
    await upload(exportConfig(oldFile));
    await screen.findByTestId("permission-item-p6");
    expect((await status()).textContent).toBe(originalResult);
    await pickAccess("Вера Лисицына", "Учёт");
    chooseMinute("evaluation-time", "16:00");
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "active");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });

  it("оставляет экран и запись браузера прежними при ошибке в другой записи файла", async () => {
    const current = withRevocation(15);
    open(current);
    await pickAccess("Вера Лисицына", "Учёт");
    chooseMinute("evaluation-time", "16:00");
    const broken = {
      ...oldFile,
      permissions: [
        ...oldFile.permissions,
        {
          ...temporary,
          id: "p7",
          subject: { type: "user" as const, id: "missing" },
        },
      ],
    };
    const beforeExport = screen.getByTestId("export-link").getAttribute("href");
    await upload(exportConfig(broken));
    expect(await screen.findByTestId("import-error")).toHaveTextContent("permissions[6]");
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    expect(screen.getByTestId("export-link")).toHaveAttribute("href", beforeExport);
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportConfig(current));
    await upload(exportConfig(oldFile));
    expect(await status()).toHaveTextContent(retainedResult);
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  });

  it("сохраняет отзыв, который состоялся во время чтения файла", async () => {
    const first = open(oldFile);
    const events = userEvent.setup();
    const file = new File([exportConfig(oldFile)], "earlier.json", { type: "application/json" });
    let finishRead!: (text: string) => void;
    const pending = new Promise<string>((resolve) => {
      finishRead = resolve;
    });
    const read = vi.spyOn(file, "text").mockReturnValue(pending);
    await pickAccess("Вера Лисицына", "Учёт");
    chooseMinute("evaluation-time", "16:00");
    await events.upload(screen.getByTestId("import-input"), file);
    expect(read).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    chooseMinute("permission-revoked-at", "15:00");
    await events.click(screen.getByTestId("permission-revoke-p6"));
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    finishRead(exportConfig(oldFile));
    await events.click(await screen.findByTestId("import-confirm"));

    expect((await status()).textContent).toBe(retainedResult);
    expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-01T16:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    const expected = exportConfig(withRevocation(15));
    expect(exportText()).toBe(expected);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(expected);
    first.unmount();
    renderApp();
    await pickAccess("Вера Лисицына", "Учёт");
    chooseMinute("evaluation-time", "16:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    expect(exportText()).toBe(expected);
  });
});
