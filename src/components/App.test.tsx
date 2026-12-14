import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Config } from "../app";
import { exportConfig } from "../app/config-file";
import { seedConfig } from "../app/seed";
import { App } from "./App";

const renderApp = () =>
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

const pick = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

describe("экран расчёта доступа", () => {
  it("предлагает выбрать сотрудника и сервис до расчёта", () => {
    renderApp();

    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
  });

  it("показывает доступ по прямому разрешению", async () => {
    renderApp();
    await pick("Борис Каримов", "Репозиторий");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  });

  it("показывает доступ по разрешению группы", async () => {
    renderApp();
    await pick("Вера Лисицына", "Репозиторий");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Разработка»");
  });

  it("показывает прямой и групповой источники вместе", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");

    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
  });

  it("сообщает об отсутствии доступа", async () => {
    renderApp();
    await pick("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });
});

describe("фильтр сотрудников", () => {
  it("показывает всех, фильтрует сотрудников и возвращает полный список", async () => {
    renderApp();
    const events = userEvent.setup();
    const groupFilter = screen.getByTestId("group-filter");
    const users = within(screen.getByTestId("user-select"));
    const userNames = () => users.getAllByRole("option").map((option) => option.textContent);

    const firstGroup = within(groupFilter).getAllByRole("option")[0];
    expect(firstGroup).toHaveTextContent("Все группы");
    expect(firstGroup).toHaveValue("");
    expect(groupFilter).toHaveValue("");
    expect(userNames()).toEqual(["Не выбран", "Анна Белова", "Борис Каримов", "Вера Лисицына"]);

    await events.selectOptions(groupFilter, "Бухгалтерия");
    expect(userNames()).toEqual(["Не выбран", "Анна Белова"]);

    await events.selectOptions(groupFilter, "Все группы");
    expect(userNames()).toEqual(["Не выбран", "Анна Белова", "Борис Каримов", "Вера Лисицына"]);
  });

  it("сохраняет видимый выбор и сбрасывает скрытого сотрудника", async () => {
    renderApp();
    const events = userEvent.setup();
    const groupFilter = screen.getByTestId("group-filter");
    const users = screen.getByTestId("user-select");
    const services = screen.getByTestId("service-select");
    const result = screen.getByTestId("access-result");

    await events.selectOptions(users, "Анна Белова");
    await events.selectOptions(services, "Учёт");
    const sources = () =>
      within(screen.getByTestId("access-sources"))
        .getAllByRole("listitem")
        .map((item) => item.textContent);

    await events.selectOptions(groupFilter, "Бухгалтерия");
    expect(users).toHaveValue("anna");
    expect(services).toHaveValue("ledger");
    expect(result).toHaveTextContent("Доступ есть");
    expect(sources()).toEqual(["Прямое разрешение", "Группа «Бухгалтерия»"]);

    await events.selectOptions(groupFilter, "Поддержка");
    expect(result).toHaveTextContent("Выберите сотрудника и сервис");
    expect(users).toHaveValue("");
    expect(services).toHaveValue("ledger");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

    await events.selectOptions(groupFilter, "Все группы");
    expect(users).toHaveValue("");
    expect(result).toHaveTextContent("Выберите сотрудника и сервис");
  });

  it("после импорта показывает новый список и сбрасывает исчезнувшие группу и сотрудника", async () => {
    renderApp();
    const events = userEvent.setup();
    const groupFilter = screen.getByTestId("group-filter");
    const users = screen.getByTestId("user-select");

    await events.selectOptions(groupFilter, "Бухгалтерия");
    await events.selectOptions(users, "Анна Белова");
    await events.selectOptions(screen.getByTestId("service-select"), "Учёт");

    const nextConfig = {
      version: 1,
      users: [{ id: "guest", name: "Новый сотрудник", groupIds: [] }],
      groups: [],
      services: [{ id: "ledger", name: "Учёт" }],
      permissions: [],
    };
    const file = new File([JSON.stringify(nextConfig)], "config.json", {
      type: "application/json",
    });
    await events.upload(screen.getByTestId("import-input"), file);
    await events.click(await screen.findByTestId("import-confirm"));
    await screen.findByTestId("import-status");

    expect(
      within(users)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Не выбран", "Новый сотрудник"]);
    expect(groupFilter).toHaveValue("");
    expect(users).toHaveValue("");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
  });
});

describe("экран объяснения доступа", () => {
  const time = (field: string, minute: string) =>
    fireEvent.change(screen.getByTestId(field), {
      target: { value: minute ? `2026-03-06T${minute}` : "" },
    });
  const explanation = () => screen.getByTestId("access-explanation");
  const rows = () => within(explanation()).queryAllByTestId(/^explanation-item-/);
  const sourceIds = () =>
    within(screen.getByTestId("access-sources"))
      .getAllByRole("listitem")
      .map((source) => source.getAttribute("data-permission-id"));
  const activeIds = () =>
    rows()
      .filter((row) => row.dataset.status === "active")
      .map((row) => row.dataset.testid?.slice("explanation-item-".length));

  const grant = async (subject: string, service: string, start: string, end: string) => {
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), subject);
    await events.selectOptions(screen.getByTestId("permission-service-select"), service);
    time("permission-starts-at", start);
    time("permission-expires-at", end);
    await events.click(screen.getByTestId("permission-add"));
  };

  it("показывает контейнер только для пары и объясняет пустую пару", async () => {
    renderApp();
    const events = userEvent.setup();
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
    await events.selectOptions(screen.getByTestId("user-select"), "Вера Лисицына");
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
    await events.selectOptions(screen.getByTestId("service-select"), "Учёт");
    expect(explanation()).toHaveTextContent("Разрешений для этой пары нет");
    expect(rows()).toHaveLength(0);
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    await events.selectOptions(screen.getByTestId("user-select"), "");
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
  });

  it("объясняет, почему после досрочного отзыва остаётся доступ через группу", async () => {
    renderApp();
    await grant("Вера Лисицына", "Репозиторий", "09:00", "18:00");
    await pick("Вера Лисицына", "Репозиторий");

    time("permission-revoked-at", "15:00");
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
    expect(rows().map((row) => row.getAttribute("data-testid"))).toEqual([
      "explanation-item-p6",
      "explanation-item-p4",
    ]);
    const direct = screen.getByTestId("explanation-item-p6");
    const group = screen.getByTestId("explanation-item-p4");
    expect(direct).toHaveTextContent("Прямое разрешение");
    expect(group).toHaveTextContent("Группа «Разработка»");
    expect(direct).toHaveTextContent("2026-03-06 09:00 — 2026-03-06 18:00");

    for (const [minute, status, label, directActive] of [
      ["08:59", "pending", "ещё не началось", false],
      ["09:00", "active", "действует", true],
      ["14:59", "active", "действует", true],
      ["15:00", "revoked", "отозвано", false],
      ["18:00", "revoked", "отозвано", false],
    ] as const) {
      time("evaluation-time", minute);
      expect(direct).toHaveAttribute("data-status", status);
      expect(direct).toHaveTextContent(label);
      expect(group).toHaveAttribute("data-status", "active");
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      expect(sourceIds()).toEqual(directActive ? ["p6", "p4"] : ["p4"]);
      expect(sourceIds()).toEqual(activeIds());
    }
    expect(direct).toHaveTextContent("отозвано с 2026-03-06 15:00");
    time("evaluation-time", "");
    expect(explanation()).toHaveTextContent("Укажите момент расчёта");
    expect(rows()).toHaveLength(0);
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    time("evaluation-time", "14:59");
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "active");
    expect(screen.getByTestId("explanation-item-p6")).toHaveTextContent(
      "действует. Срок 2026-03-06 09:00 — 2026-03-06 18:00",
    );
    expect(screen.getByTestId("explanation-item-p6")).not.toHaveTextContent("отозвано");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(sourceIds()).toEqual(["p6", "p4"]);
    expect(sourceIds()).toEqual(activeIds());
  });

  it("показывает окончание и отзыв у групповых разрешений без других источников", async () => {
    renderApp();
    await grant("Группа «Поддержка»", "Учёт", "09:00", "18:00");
    await grant("Группа «Поддержка»", "Учёт", "11:00", "18:00");
    await pick("Борис Каримов", "Учёт");
    time("permission-revoked-at", "15:00");
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));

    time("evaluation-time", "15:00");
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
    expect(screen.getByTestId("explanation-item-p7")).toHaveAttribute("data-status", "active");
    expect(sourceIds()).toEqual(["p7"]);

    time("evaluation-time", "17:59");
    expect(screen.getByTestId("explanation-item-p7")).toHaveAttribute("data-status", "active");
    for (const minute of ["18:00", "18:01"]) {
      time("evaluation-time", minute);
      expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
      expect(screen.getByTestId("explanation-item-p7")).toHaveAttribute("data-status", "expired");
      expect(screen.getByTestId("explanation-item-p7")).toHaveTextContent("истекло");
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    }
  });

  it("показывает отзыв группы на старте как будущий до начала и состоявшийся с начала", async () => {
    renderApp();
    await grant("Группа «Поддержка»", "Учёт", "09:00", "18:00");
    await pick("Борис Каримов", "Учёт");
    time("permission-revoked-at", "09:00");
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
    for (const [minute, status] of [
      ["08:59", "pending"],
      ["09:00", "revoked"],
      ["15:00", "revoked"],
      ["18:01", "revoked"],
    ]) {
      time("evaluation-time", minute);
      expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", status);
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    }
  });

  it("даёт доступ через все группы сотрудника независимо от фильтра и сохраняет порядок", async () => {
    renderApp();
    const events = userEvent.setup();
    const multiGroup: Config = {
      ...seedConfig,
      users: seedConfig.users.map((user) =>
        user.id === "anna" ? { ...user, groupIds: ["accounting", "support"] } : user,
      ),
      permissions: [
        { ...seedConfig.permissions[4], id: "g2", serviceId: "ledger" },
        { ...seedConfig.permissions[0], id: "d1" },
        { ...seedConfig.permissions[1], id: "g1" },
        {
          ...seedConfig.permissions[0],
          id: "d2",
          startsAt: new Date(2026, 2, 6, 9).toISOString(),
          expiresAt: new Date(2026, 2, 6, 18).toISOString(),
        },
      ],
    };
    await events.upload(
      screen.getByTestId("import-input"),
      new File([exportConfig(multiGroup)], "config.json", {
        type: "application/json",
      }),
    );
    await events.click(await screen.findByTestId("import-confirm"));
    await screen.findByTestId("import-status");
    await events.selectOptions(screen.getByTestId("group-filter"), "Бухгалтерия");
    await pick("Анна Белова", "Учёт");
    for (const [minute, status] of [
      ["08:59", "pending"],
      ["09:00", "active"],
      ["18:00", "expired"],
    ]) {
      time("evaluation-time", minute);
      expect(rows().map((row) => [row.getAttribute("data-testid"), row.dataset.status])).toEqual([
        ["explanation-item-d1", "active"],
        ["explanation-item-d2", status],
        ["explanation-item-g2", "active"],
        ["explanation-item-g1", "active"],
      ]);
      expect(sourceIds()).toEqual(activeIds());
    }
    await events.selectOptions(screen.getByTestId("group-filter"), "Разработка");
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
  });

  it("сбрасывает отсутствующий сервис после импорта и ждёт нового выбора", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");
    expect(explanation()).toBeVisible();
    const events = userEvent.setup();
    const noLedger = {
      ...seedConfig,
      services: seedConfig.services.filter(({ id }) => id !== "ledger"),
      permissions: seedConfig.permissions.filter(({ serviceId }) => serviceId !== "ledger"),
    };
    const load = async (config: Config) => {
      const file = new File([exportConfig(config)], "config.json", { type: "application/json" });
      await events.upload(screen.getByTestId("import-input"), file);
      await events.click(await screen.findByTestId("import-confirm"));
      expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    };

    await load(noLedger);
    expect(screen.getByTestId("user-select")).toHaveValue("anna");
    expect(screen.getByTestId("service-select")).toHaveValue("");
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    await load(seedConfig);
    expect(screen.getByTestId("service-select")).toHaveValue("");
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
    await events.selectOptions(screen.getByTestId("service-select"), "Учёт");
    expect(rows()).toHaveLength(2);
  });

  it("объясняет постоянные права после импорта файла прежнего формата", async () => {
    renderApp();
    const events = userEvent.setup();
    const legacy = {
      version: 1,
      users: [{ id: "anna", name: "Анна Белова", groupIds: ["accounting"] }],
      groups: [{ id: "accounting", name: "Бухгалтерия" }],
      services: [{ id: "ledger", name: "Учёт" }],
      permissions: [
        { id: "p1", subject: { type: "user", id: "anna" }, serviceId: "ledger" },
        { id: "p2", subject: { type: "group", id: "accounting" }, serviceId: "ledger" },
      ],
    };
    const previous = new File([JSON.stringify(legacy)], "config-v1.json", {
      type: "application/json",
    });
    await events.upload(screen.getByTestId("import-input"), previous);
    await events.click(await screen.findByTestId("import-confirm"));
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    await pick("Анна Белова", "Учёт");
    for (const value of ["2020-01-01T08:59", "2040-12-31T18:00"]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(activeIds()).toEqual(["p1", "p2"]);
      expect(rows()).toHaveLength(2);
      expect(sourceIds()).toEqual(activeIds());
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    }
  });
});
