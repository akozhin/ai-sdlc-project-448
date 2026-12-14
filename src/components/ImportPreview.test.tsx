import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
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
