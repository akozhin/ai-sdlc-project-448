import { describe, expect, it } from "vitest";
import { calculateAccess } from "../domain/access";
import { CONFIG_VERSION, exportConfig, parseConfigFile } from "./config-file";
import { seedConfig } from "./seed";

const parseWith = (change: (file: Record<string, any>) => void) => {
  const file = JSON.parse(exportConfig(seedConfig));
  change(file);
  return parseConfigFile(JSON.stringify(file));
};

const errorsOf = (result: ReturnType<typeof parseConfigFile>) => (result.ok ? [] : result.errors);

describe("экспорт и импорт конфигурации", () => {
  it("пишет в файл целочисленную версию формата", () => {
    const file = JSON.parse(exportConfig(seedConfig));

    expect(file.version).toBe(CONFIG_VERSION);
    expect(Number.isInteger(file.version)).toBe(true);
  });

  it("возвращает ту же конфигурацию после экспорта и импорта", () => {
    const result = parseConfigFile(exportConfig(seedConfig));

    expect(result).toEqual({ ok: true, config: seedConfig });
  });

  it("принимает пустую конфигурацию", () => {
    const empty = { users: [], groups: [], services: [], permissions: [] };

    expect(parseConfigFile(exportConfig(empty))).toEqual({ ok: true, config: empty });
  });

  it("игнорирует неизвестные поля, чтобы файлы с будущими необязательными полями читались", () => {
    const result = parseWith((file) => {
      file.exportedBy = "later";
      file.users[0].nickname = "an";
    });

    expect(result).toEqual({ ok: true, config: seedConfig });
  });
});

describe("проверка файла импорта", () => {
  it("отвергает текст, который не разбирается как JSON", () => {
    expect(errorsOf(parseConfigFile("{oops"))).toEqual(["Файл не разбирается как JSON"]);
  });

  it("отвергает корень, который не объект", () => {
    expect(errorsOf(parseConfigFile("[]"))).toEqual(["Файл должен содержать объект конфигурации"]);
    expect(errorsOf(parseConfigFile("null"))).toEqual([
      "Файл должен содержать объект конфигурации",
    ]);
  });

  it("отвергает файл без версии", () => {
    expect(errorsOf(parseWith((file) => delete file.version))).toEqual([
      "Нет поля version с целым числом",
    ]);
  });

  it("отвергает нецелую версию", () => {
    expect(errorsOf(parseWith((file) => (file.version = "1")))).toEqual([
      "Нет поля version с целым числом",
    ]);
  });

  it("отвергает версию новее поддерживаемой", () => {
    expect(errorsOf(parseWith((file) => (file.version = CONFIG_VERSION + 1)))).toEqual([
      `Версия формата ${CONFIG_VERSION + 1} новее поддерживаемой ${CONFIG_VERSION}`,
    ]);
  });

  it("отвергает отсутствующий список", () => {
    expect(errorsOf(parseWith((file) => delete file.groups))).toEqual([
      "Поле groups должно быть списком",
    ]);
  });

  it("отвергает запись неправильной формы с указанием места", () => {
    expect(errorsOf(parseWith((file) => (file.users[1].name = 5)))).toEqual([
      "users[1]: поле name должно быть непустой строкой",
    ]);
  });

  it("отвергает повтор идентификатора", () => {
    const result = parseWith((file) => (file.services[1].id = "ledger"));

    expect(errorsOf(result)).toContain("services[1]: идентификатор «ledger» уже занят");
  });

  it("отвергает разрешение на несуществующего пользователя", () => {
    const result = parseWith((file) => (file.permissions[0].subject.id = "nobody"));

    expect(errorsOf(result)).toEqual(["permissions[0]: нет пользователя «nobody»"]);
  });

  it("отвергает разрешение на несуществующую группу", () => {
    const result = parseWith((file) => (file.permissions[1].subject.id = "ghosts"));

    expect(errorsOf(result)).toEqual(["permissions[1]: нет группы «ghosts»"]);
  });

  it("отвергает разрешение на несуществующий сервис", () => {
    const result = parseWith((file) => (file.permissions[2].serviceId = "vault"));

    expect(errorsOf(result)).toEqual(["permissions[2]: нет сервиса «vault»"]);
  });

  it("отвергает пользователя в несуществующей группе", () => {
    const result = parseWith((file) => file.users[0].groupIds.push("ghosts"));

    expect(errorsOf(result)).toEqual(["users[0]: нет группы «ghosts»"]);
  });

  it("отвергает неизвестный тип субъекта", () => {
    const result = parseWith((file) => (file.permissions[0].subject.type = "team"));

    expect(errorsOf(result)).toEqual(["permissions[0]: тип субъекта должен быть user или group"]);
  });

  it("собирает все ошибки файла, а не только первую", () => {
    const result = parseWith((file) => {
      file.permissions[0].serviceId = "vault";
      file.permissions[1].subject.id = "ghosts";
    });

    expect(errorsOf(result)).toHaveLength(2);
  });
});

describe("интервалы в файле конфигурации", () => {
  const startsAt = "2026-03-01T06:00:00.000Z";
  const expiresAt = "2026-03-01T15:00:00.000Z";

  it("сохраняет обе границы в UTC после экспорта и импорта", () => {
    const original = {
      ...seedConfig,
      permissions: [
        ...seedConfig.permissions,
        {
          id: "p6",
          subject: { type: "user" as const, id: "vera" },
          serviceId: "ledger",
          startsAt,
          expiresAt,
        },
      ],
    };

    const encoded = exportConfig(original);
    expect(JSON.parse(encoded).permissions[5]).toMatchObject({ startsAt, expiresAt });
    const parsed = parseConfigFile(encoded);
    expect(parsed).toEqual({ ok: true, config: original });
    if (!parsed.ok) {
      throw new Error(parsed.errors.join(", "));
    }

    const query = { userId: "vera", serviceId: "ledger", at: new Date("2026-03-01T10:00:00Z") };
    const before = calculateAccess(original, query);
    expect(before).toEqual({ granted: true, sources: [{ kind: "direct", permissionId: "p6" }] });
    expect(calculateAccess(parsed.config, query)).toEqual(before);
  });

  it.each([
    { reason: "пропущено окончание", interval: { startsAt } },
    { reason: "пропущено начало", interval: { expiresAt } },
    { reason: "пропущена зона", interval: { startsAt: "2026-03-01T06:00", expiresAt } },
    {
      reason: "несуществующая дата",
      interval: { startsAt: "2026-02-30T06:00:00.000Z", expiresAt },
    },
    { reason: "пустой интервал", interval: { startsAt, expiresAt: startsAt } },
    { reason: "обратный порядок", interval: { startsAt: expiresAt, expiresAt: startsAt } },
  ])("отвергает файл, если $reason", ({ interval }) => {
    const result = parseWith((file) => Object.assign(file.permissions[0], interval));

    expect(result.ok).toBe(false);
    expect(errorsOf(result)[0]).toMatch(/^permissions\[0\]:/);
  });
});

describe("момент отзыва в файле конфигурации", () => {
  const startsAt = "2026-03-01T09:00:00.000Z";
  const expiresAt = "2026-03-01T18:00:00.000Z";
  const revokedAt = "2026-03-01T15:00:00.000Z";

  it("сохраняет момент отзыва и результат до и после него при переносе файла", () => {
    const permission = {
      id: "p6",
      subject: { type: "user" as const, id: "vera" },
      serviceId: "ledger",
      startsAt,
      expiresAt,
      revokedAt,
    };
    const original = { ...seedConfig, permissions: [...seedConfig.permissions, permission] };
    const exported = exportConfig(original);
    expect(JSON.parse(exported)).toMatchObject({ version: 1 });
    const parsed = parseConfigFile(exported);
    expect(parsed).toEqual({ ok: true, config: original });
    if (!parsed.ok) {
      throw new Error(parsed.errors.join(", "));
    }

    for (const [minute, expected] of [
      ["14:59", { granted: true, sources: [{ kind: "direct", permissionId: "p6" }] }],
      ["15:00", { granted: false, sources: [] }],
      ["15:01", { granted: false, sources: [] }],
    ] as const) {
      const query = {
        userId: "vera",
        serviceId: "ledger",
        at: new Date(`2026-03-01T${minute}:00Z`),
      };
      expect(calculateAccess(original, query)).toEqual(expected);
      expect(calculateAccess(parsed.config, query)).toEqual(expected);
    }
  });

  it("принимает отзыв на начале срока и сохраняет исходные границы", () => {
    const result = parseWith((file) =>
      Object.assign(file.permissions[0], {
        startsAt,
        expiresAt,
        revokedAt: startsAt,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error(result.errors.join(", "));
    }

    expect(result.config.permissions[0]).toMatchObject({
      startsAt,
      expiresAt,
      revokedAt: startsAt,
    });
    expect(
      calculateAccess(result.config, {
        userId: "anna",
        serviceId: "ledger",
        at: new Date(startsAt),
      }).sources,
    ).toEqual([{ kind: "group", permissionId: "p2", groupId: "accounting" }]);
  });

  it.each([
    { reason: "постоянное разрешение", time: { revokedAt } },
    { reason: "нет зоны", time: { startsAt, expiresAt, revokedAt: "2026-03-01T15:00" } },
    { reason: "раньше начала", time: { startsAt, expiresAt, revokedAt: "2026-03-01T08:59:00Z" } },
    { reason: "совпадает с концом", time: { startsAt, expiresAt, revokedAt: expiresAt } },
    { reason: "позже срока", time: { startsAt, expiresAt, revokedAt: "2026-03-01T18:01:00Z" } },
    { reason: "нет значения", time: { startsAt, expiresAt, revokedAt: null } },
    { reason: "не строка", time: { startsAt, expiresAt, revokedAt: 123 } },
    {
      reason: "невозможная дата",
      time: { startsAt, expiresAt, revokedAt: "2026-02-30T15:00:00Z" },
    },
    {
      reason: "ненулевые секунды",
      time: { startsAt, expiresAt, revokedAt: "2026-03-01T15:00:01Z" },
    },
  ])("отклоняет файл с некорректным отзывом: $reason", ({ time }) => {
    const result = parseWith((file) => Object.assign(file.permissions[0], time));

    expect(result.ok).toBe(false);
    expect(errorsOf(result)[0]).toMatch(/^permissions\[0\]:.*revokedAt/);
  });
});
