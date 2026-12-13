import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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
