import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { useSimulator } from "../app";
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

const exported = () => {
  const href = screen.getByTestId("export-link").getAttribute("href")!;
  return decodeURIComponent(href.slice(href.indexOf(",") + 1));
};

const storageSnapshot = () => Object.entries(localStorage).sort();

const accessSnapshot = () => ({
  group: (screen.getByTestId("group-filter") as HTMLSelectElement).value,
  user: (screen.getByTestId("user-select") as HTMLSelectElement).value,
  service: (screen.getByTestId("service-select") as HTMLSelectElement).value,
  time: (screen.getByTestId("evaluation-time") as HTMLInputElement).value,
  result: screen.getByTestId("access-result").textContent,
  sources: screen.queryByTestId("access-sources")?.innerHTML,
  explanation: screen.queryByTestId("access-explanation")?.innerHTML,
});

const upload = async (text: string) => {
  const file = new File([text], "config.json", { type: "application/json" });
  await userEvent.setup().upload(screen.getByTestId("import-input"), file);
};

it("до подтверждения сохраняет выбор, расчёт, экспорт и всё локальное хранилище", async () => {
  localStorage.setItem(STORAGE_KEY, exportConfig(seedConfig));
  localStorage.setItem("other-application", "keep this value");
  renderApp();
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("group-filter"), "accounting");
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  await events.selectOptions(screen.getByTestId("service-select"), "ledger");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-03-06T16:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");

  const before = { access: accessSnapshot(), file: exported(), storage: storageSnapshot() };
  const withoutAccess = {
    ...seedConfig,
    permissions: seedConfig.permissions.filter(({ id }) => id !== "p1" && id !== "p2"),
  };
  await upload(exportConfig(withoutAccess));

  expect(accessSnapshot()).toEqual(before.access);
  expect(exported()).toBe(before.file);
  expect(storageSnapshot()).toEqual(before.storage);
  const preview = within(await screen.findByTestId("import-preview"));
  expect(preview.getByTestId("import-confirm")).toBeEnabled();
  expect(preview.getByTestId("import-cancel")).toBeEnabled();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
});

const minute = (id: string, value: string) =>
  fireEvent.change(screen.getByTestId(id), { target: { value: `2026-03-06T${value}` } });

const pickVera = async () => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("group-filter"), "development");
  await events.selectOptions(screen.getByTestId("user-select"), "vera");
  await events.selectOptions(screen.getByTestId("service-select"), "ledger");
  minute("evaluation-time", "16:00");
};

const grantVera = async () => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("permission-subject-select"), "user:vera");
  await events.selectOptions(screen.getByTestId("permission-service-select"), "ledger");
  minute("permission-starts-at", "09:00");
  minute("permission-expires-at", "18:00");
  await events.click(screen.getByTestId("permission-add"));
};

const revokeVera = async () => {
  minute("permission-revoked-at", "15:00");
  await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
};

const previewRows = () =>
  screen
    .queryAllByTestId(/^import-preview-(added|removed|changed|kept)-/)
    .map((row) => row.getAttribute("data-testid"));

const noPreview = () => {
  for (const id of ["import-preview", "import-confirm", "import-cancel"]) {
    expect(screen.queryByTestId(id)).not.toBeInTheDocument();
  }
};

const click = async (id: string) => userEvent.setup().click(await screen.findByTestId(id));

const withP3Changed = () => ({
  ...seedConfig,
  permissions: seedConfig.permissions.map((item) =>
    item.id === "p3" ? { ...item, serviceId: "mail" } : item,
  ),
});

it("показывает ровно p5, p6 и p3 и сохраняет файл только по подтверждению", async () => {
  renderApp();
  const original = JSON.parse(exported()) as Config;
  expect(original.permissions.map(({ id }) => id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  await grantVera();
  await click("permission-remove-p5");
  await pickVera();
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");

  const incoming = {
    ...original,
    permissions: original.permissions.map((item) =>
      item.id === "p3" ? { ...item, serviceId: "mail" } : item,
    ),
  };
  const expected = exportConfig(incoming);
  await upload(expected);
  await screen.findByTestId("import-preview");
  expect(previewRows().sort()).toEqual([
    "import-preview-added-p5",
    "import-preview-changed-p3",
    "import-preview-removed-p6",
  ]);
  const changed = screen.getByTestId("import-preview-changed-p3");
  expect(changed).toHaveTextContent(/Борис Каримов.*Репозиторий.*→.*Почта/);
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");

  await click("import-confirm");
  noPreview();
  expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  expect(screen.getByTestId("permission-remove-p5")).toBeInTheDocument();
  expect(screen.queryByTestId("permission-remove-p6")).not.toBeInTheDocument();
  expect(exported()).toBe(expected);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(expected);
  expect(sessionStorage.length).toBe(0);
});

it("отменяет предпросмотр без записи даже при пустом хранилище", async () => {
  renderApp();
  await pickVera();
  const before = { access: accessSnapshot(), file: exported(), storage: storageSnapshot() };
  expect(before.storage).toEqual([]);

  await upload(exportConfig(withP3Changed()));
  await click("import-cancel");

  noPreview();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(accessSnapshot()).toEqual(before.access);
  expect(exported()).toBe(before.file);
  expect(storageSnapshot()).toEqual(before.storage);
  expect(sessionStorage.length).toBe(0);
});

it("восстанавливает все параметры расчёта при перезагрузке с предпросмотром", async () => {
  const first = renderApp();
  await grantVera();
  await pickVera();
  localStorage.setItem("other-application", "retained");
  const before = { access: accessSnapshot(), file: exported(), storage: storageSnapshot() };
  expect(before.access.result).toBe("Доступ есть");
  expect(screen.getByTestId("access-sources").querySelector("li")).toHaveAttribute(
    "data-permission-id",
    "p6",
  );
  await upload(exportConfig(seedConfig));
  expect(await screen.findByTestId("import-preview-removed-p6")).toBeVisible();
  expect(Object.values(sessionStorage).map((text) => JSON.parse(text))).toEqual([
    {
      groupId: "development",
      userId: "vera",
      serviceId: "ledger",
      evaluationTime: "2026-03-06T16:00",
    },
  ]);

  first.unmount();
  const second = renderApp();

  noPreview();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(accessSnapshot()).toEqual(before.access);
  expect(screen.getByTestId("access-sources").querySelector("li")).toHaveAttribute(
    "data-permission-id",
    "p6",
  );
  expect(exported()).toBe(before.file);
  expect(storageSnapshot()).toEqual(before.storage);
  expect(sessionStorage.length).toBe(0);
  second.unmount();
  renderApp();
  expect(screen.getByTestId("user-select")).toHaveValue("");
});

it("предлагает сохранить отзыв из фактической цепочки экспорт, отзыв, импорт", async () => {
  renderApp();
  await grantVera();
  await pickVera();
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  const file = exported();
  await revokeVera();
  const revoked = exported();
  const parsed = JSON.parse(revoked) as Config;
  const kept = parsed.permissions.find(({ id }) => id === "p6");
  expect(kept).toMatchObject({
    startsAt: new Date("2026-03-06T09:00").toISOString(),
    expiresAt: new Date("2026-03-06T18:00").toISOString(),
    revokedAt: new Date("2026-03-06T15:00").toISOString(),
  });

  await upload(file);
  const row = await screen.findByTestId("import-preview-kept-p6");
  expect(previewRows()).toEqual(["import-preview-kept-p6"]);
  expect(row).toHaveTextContent(/Сохранён отзыв p6.*Вера Лисицына.*Учёт.*15:00/);
  expect(screen.queryByTestId("import-preview-empty")).not.toBeInTheDocument();

  await click("import-confirm");
  expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-06T16:00");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  expect(exported()).toBe(revoked);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(revoked);
  expect(screen.getByTestId("import-status")).toHaveTextContent(
    "Конфигурация заменена. Сохранено локальных отзывов: 1",
  );
});

it("показывает более ранний отзыв файла изменением и совпадающий файл пустым", async () => {
  renderApp();
  await grantVera();
  await revokeVera();

  const same = exported();
  await upload(same);
  expect(await screen.findByTestId("import-preview-empty")).toHaveTextContent("Изменений нет");
  expect(previewRows()).toEqual([]);
  expect(screen.queryByTestId("import-preview-directory")).not.toBeInTheDocument();
  expect(screen.getByTestId("import-confirm")).toBeEnabled();
  expect(screen.getByTestId("import-cancel")).toBeEnabled();

  const earlier = same.replace(
    new Date("2026-03-06T15:00").toISOString(),
    new Date("2026-03-06T14:00").toISOString(),
  );
  await upload(earlier);
  const changed = await screen.findByTestId("import-preview-changed-p6");
  expect(previewRows()).toEqual(["import-preview-changed-p6"]);
  expect(changed).toHaveTextContent(/отозвано с .*15:00.*→.*отозвано с .*14:00/);
  expect(screen.queryByTestId("import-preview-empty")).not.toBeInTheDocument();
});

it("показывает изменения справочников с именами и членством отдельно", async () => {
  localStorage.setItem(
    STORAGE_KEY,
    exportConfig({
      ...seedConfig,
      services: [...seedConfig.services, { id: "unused", name: "Старый портал" }],
    }),
  );
  renderApp();
  await upload(
    exportConfig({
      ...seedConfig,
      users: seedConfig.users.map((user) =>
        user.id === "anna" ? { ...user, groupIds: [] } : user,
      ),
      groups: [...seedConfig.groups, { id: "analytics", name: "Аналитика" }],
      services: seedConfig.services.map((service) =>
        service.id === "ledger" ? { ...service, name: "Финансовый учёт" } : service,
      ),
    }),
  );
  const directory = within(await screen.findByTestId("import-preview-directory"));
  const lines = directory.getAllByRole("listitem").map((row) => row.textContent);
  expect(lines).toEqual([
    expect.stringMatching(
      /Изменение сотрудника.*Анна Белова.*Бухгалтерия.*→.*Анна Белова.*без групп/,
    ),
    expect.stringMatching(/Добавление группы.*Аналитика/),
    expect.stringMatching(/Изменение сервиса.*Учёт.*→.*Финансовый учёт/),
    expect.stringMatching(/Удаление сервиса.*Старый портал/),
  ]);
  expect(previewRows()).toEqual([]);
  expect(screen.queryByTestId("import-preview-empty")).not.toBeInTheDocument();
});

const pendingFile = () => {
  const file = new File([], "pending.json", { type: "application/json" });
  let resolve!: (value: string) => void;
  let reject!: (reason: Error) => void;
  const text = new Promise<string>((success, failure) => {
    resolve = success;
    reject = failure;
  });
  vi.spyOn(file, "text").mockReturnValue(text);
  return { file, resolve, reject };
};

it("при новом выборе сразу скрывает старый файл, показывает ошибку и восстанавливается", async () => {
  renderApp();
  const original = exported();
  await upload(exportConfig(withP3Changed()));
  expect(await screen.findByTestId("import-preview-changed-p3")).toBeVisible();
  const input = screen.getByTestId("import-input");
  fireEvent.change(input, { target: { files: [] } });
  expect(screen.getByTestId("import-preview-changed-p3")).toBeVisible();
  expect(screen.getByTestId("import-confirm")).toBeEnabled();

  const pending = pendingFile();
  await userEvent.setup().upload(input, pending.file);
  noPreview();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  expect(sessionStorage.length).toBe(0);
  await act(async () => pending.resolve("{malformed"));
  expect(screen.getByTestId("import-error")).toHaveTextContent("Файл не разбирается как JSON");
  noPreview();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(exported()).toBe(original);
  expect(storageSnapshot()).toEqual([]);

  await upload(original);
  expect(await screen.findByTestId("import-preview-empty")).toBeVisible();
  expect(previewRows()).toEqual([]);
  expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
});

it.each([
  ["отложенный успех", true],
  ["отложенную ошибку", false],
])("игнорирует %s прежнего чтения", async (_label, success) => {
  renderApp();
  const pending = pendingFile();
  await userEvent.setup().upload(screen.getByTestId("import-input"), pending.file);
  const latest = exportConfig(withP3Changed());
  await upload(latest);
  expect(await screen.findByTestId("import-preview-changed-p3")).toBeVisible();

  await act(async () => {
    if (success) {
      pending.resolve(exportConfig({ ...seedConfig, permissions: [] }));
    } else {
      pending.reject(new Error("Cannot read first file"));
    }
  });

  expect(previewRows()).toEqual(["import-preview-changed-p3"]);
  expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  await click("import-confirm");
  expect(exported()).toBe(latest);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(latest);
});

it("показывает ошибку чтения последнего файла и оставляет данные прежними", async () => {
  renderApp();
  const before = exported();
  const { file, reject } = pendingFile();
  await userEvent.setup().upload(screen.getByTestId("import-input"), file);
  await act(async () => reject(new Error("Cannot read current file")));
  expect(screen.getByTestId("import-error")).toHaveTextContent("Не удалось прочитать файл");
  noPreview();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(exported()).toBe(before);
  expect(storageSnapshot()).toEqual([]);
});

it("обновляет предпросмотр после отзыва, а отмена сохраняет правку", async () => {
  renderApp();
  await grantVera();
  await pickVera();
  await upload(exported());
  expect(await screen.findByTestId("import-preview-empty")).toBeVisible();

  await revokeVera();
  expect(screen.getByTestId("import-preview-updated")).toHaveTextContent(
    "Текущая конфигурация изменилась. Предпросмотр обновлён.",
  );
  expect(screen.getByTestId("import-preview-kept-p6")).toHaveTextContent("15:00");
  expect(previewRows()).toEqual(["import-preview-kept-p6"]);
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  const afterRevoke = { access: accessSnapshot(), file: exported(), storage: storageSnapshot() };
  const expectedRevocation = new Date("2026-03-06T15:00").toISOString();
  const expectSavedRevocation = () => {
    for (const json of [exported(), localStorage.getItem(STORAGE_KEY)!]) {
      const current = JSON.parse(json) as Config;
      expect(current.permissions.find(({ id }) => id === "p6")?.revokedAt).toBe(expectedRevocation);
    }
  };
  expectSavedRevocation();

  await click("import-cancel");
  noPreview();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(accessSnapshot()).toEqual(afterRevoke.access);
  expect(exported()).toBe(afterRevoke.file);
  expect(storageSnapshot()).toEqual(afterRevoke.storage);
  expectSavedRevocation();
  expect(sessionStorage.length).toBe(0);
});

it("отклоняет устаревшее подтверждение и применяет только обновлённый результат", async () => {
  renderApp();
  const initial = exported();
  await upload(initial);
  expect(await screen.findByTestId("import-preview-empty")).toBeVisible();

  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("permission-subject-select"), "user:vera");
  await events.selectOptions(screen.getByTestId("permission-service-select"), "ledger");
  const grant = screen.getByTestId("permission-add");
  const staleConfirm = screen.getByTestId("import-confirm");
  act(() => {
    fireEvent.click(grant);
    expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
    fireEvent.click(staleConfirm);
  });

  expect(screen.getByTestId("permission-item-p6")).toBeVisible();
  expect(JSON.parse(exported()).permissions.map(({ id }: { id: string }) => id)).toContain("p6");
  expect(localStorage.getItem(STORAGE_KEY)).toBe(exported());
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(screen.getByTestId("import-preview-updated")).toHaveTextContent("Предпросмотр обновлён.");
  expect(screen.getByTestId("import-preview-removed-p6")).toBeVisible();
  expect(screen.getByTestId("import-confirm")).toBeEnabled();

  await click("import-confirm");
  expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
  expect(screen.getByTestId("import-status").textContent).toBe("Конфигурация заменена");
  expect(exported()).toBe(initial);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(initial);
});

it("сбрасывает исчезнувшие получателя и сервис в форме выдачи после подтверждения", async () => {
  renderApp();
  const events = userEvent.setup();
  const assignee = screen.getByTestId("permission-subject-select");
  const service = screen.getByTestId("permission-service-select");
  const grant = screen.getByTestId("permission-add");
  await events.selectOptions(assignee, "user:vera");
  await events.selectOptions(service, "ledger");
  expect(grant).toBeEnabled();

  const incoming = {
    ...seedConfig,
    users: seedConfig.users.filter(({ id }) => id !== "vera"),
    services: seedConfig.services.filter(({ id }) => id !== "ledger"),
    permissions: seedConfig.permissions.filter(({ serviceId }) => serviceId !== "ledger"),
  };
  await upload(exportConfig(incoming));
  await screen.findByTestId("import-preview");
  expect(grant).toBeEnabled();
  await click("import-confirm");

  expect(assignee).toHaveValue("");
  expect(service).toHaveValue("");
  expect(grant).toBeDisabled();
  await events.click(grant);
  expect(exported()).toBe(exportConfig(incoming));
  expect(localStorage.getItem(STORAGE_KEY)).toBe(exported());
});

it("не сохраняет выдачу для исчезнувших получателя или сервиса", () => {
  const { result } = renderHook(useSimulator);
  const noInterval = { startsAt: "", expiresAt: "" };
  expect(
    result.current.grantPermission({ type: "user", id: "missing" }, "ledger", noInterval),
  ).toBe("invalid-target");
  expect(result.current.grantPermission({ type: "user", id: "vera" }, "missing", noInterval)).toBe(
    "invalid-target",
  );
  expect(result.current.config).toEqual(seedConfig);
  expect(storageSnapshot()).toEqual([]);
});

it("различает два локально одинаковых момента отзыва при переводе часов", async () => {
  vi.stubEnv("TZ", "Europe/Berlin");
  try {
    const permission = {
      id: "p6",
      subject: { type: "user" as const, id: "vera" },
      serviceId: "ledger",
      startsAt: "2026-10-25T00:00:00.000Z",
      expiresAt: "2026-10-25T02:00:00.000Z",
      revokedAt: "2026-10-25T01:30:00.000Z",
    };
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        permissions: [...seedConfig.permissions, permission],
      }),
    );
    renderApp();
    await upload(
      exportConfig({
        ...seedConfig,
        permissions: [
          ...seedConfig.permissions,
          { ...permission, revokedAt: "2026-10-25T00:30:00.000Z" },
        ],
      }),
    );
    expect(await screen.findByTestId("import-preview-changed-p6")).toHaveTextContent(
      /отозвано с 2026-10-25 02:30 UTC\+01:00.*→.*отозвано с 2026-10-25 02:30 UTC\+02:00/,
    );
  } finally {
    vi.unstubAllEnvs();
  }
});

it("позволяет подтвердить импорт при недоступном хранилище вкладки", async () => {
  const original = Storage.prototype.setItem;
  const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (this === sessionStorage) {
      throw new DOMException("Storage blocked", "SecurityError");
    }
    original.call(this, key, value);
  });

  try {
    renderApp();
    const file = exportConfig(withP3Changed());
    await upload(file);
    expect(await screen.findByTestId("import-preview-changed-p3")).toBeVisible();
    await click("import-confirm");
    expect(exported()).toBe(file);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(file);
  } finally {
    setItem.mockRestore();
  }
});

it("повторно принимает снимок срока и отзыва на нижней границе", async () => {
  renderApp();
  await grantVera();
  await pickVera();
  const original = exported();
  const startsAt = new Date("2026-03-06T09:00").toISOString();
  const expiresAt = new Date("2026-03-06T18:00").toISOString();
  const expectOriginalGrant = () => {
    expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-06T16:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    const sources = [...screen.getByTestId("access-sources").querySelectorAll("li")];
    expect(sources.map((source) => source.dataset.permissionId)).toEqual(["p6"]);
    expect(JSON.parse(exported()).permissions[5]).toMatchObject({ id: "p6", startsAt, expiresAt });
  };
  expectOriginalGrant();
  await upload(original);
  await click("import-confirm");
  expectOriginalGrant();

  const withStartRevoked = JSON.parse(original) as Config;
  withStartRevoked.permissions[5] = {
    ...withStartRevoked.permissions[5],
    startsAt,
    expiresAt,
    revokedAt: startsAt,
  };
  await upload(exportConfig(withStartRevoked));
  await click("import-confirm");
  expect(screen.getByTestId("import-status").textContent).toBe("Конфигурация заменена");
  minute("evaluation-time", "09:00");
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  expect(JSON.parse(exported()).permissions[5]).toMatchObject({
    startsAt,
    expiresAt,
    revokedAt: startsAt,
  });
});

it("отклоняет недопустимые отзывы, сохраняя всю конфигурацию", async () => {
  renderApp();
  await grantVera();
  const original = exported();
  const storage = storageSnapshot();
  for (const [index, revokedAt] of [
    [5, new Date("2026-03-06T08:59").toISOString()],
    [5, new Date("2026-03-06T18:00").toISOString()],
    [5, new Date("2026-03-06T18:01").toISOString()],
    [0, new Date("2026-03-06T15:00").toISOString()],
    [5, "invalid"],
    [5, null],
    [5, 15],
    [5, "2026-02-31T12:00:00.000Z"],
    [5, "2026-03-06T15:00"],
    [5, new Date("2026-03-06T15:00:02").toISOString()],
  ] as const) {
    const file = JSON.parse(original);
    file.permissions[index].revokedAt = revokedAt;
    await upload(JSON.stringify(file));
    expect(await screen.findByTestId("import-error")).toHaveTextContent(`permissions[${index}]`);
    noPreview();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    expect(exported()).toBe(original);
    expect(storageSnapshot()).toEqual(storage);
  }
});
