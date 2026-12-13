import { describe, expect, it } from "vitest";
import { calculateAccess, evaluateAccess } from "./access";
import type { Config } from "./model";

const config: Config = {
  users: [
    { id: "anna", name: "Анна Белова", groupIds: ["accounting", "support"] },
    { id: "boris", name: "Борис Каримов", groupIds: ["support"] },
    { id: "vera", name: "Вера Лисицына", groupIds: [] },
  ],
  groups: [
    { id: "accounting", name: "Бухгалтерия" },
    { id: "support", name: "Поддержка" },
  ],
  services: [
    { id: "ledger", name: "Учёт" },
    { id: "mail", name: "Почта" },
  ],
  permissions: [
    { id: "p1", subject: { type: "user", id: "boris" }, serviceId: "ledger" },
    { id: "p2", subject: { type: "group", id: "accounting" }, serviceId: "ledger" },
    { id: "p3", subject: { type: "group", id: "support" }, serviceId: "mail" },
    { id: "p4", subject: { type: "user", id: "anna" }, serviceId: "mail" },
  ],
};

const at = new Date("2026-10-06T12:00:00Z");

describe("calculateAccess", () => {
  it("даёт доступ по прямому разрешению", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "ledger", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "direct", permissionId: "p1" }]);
  });

  it("даёт доступ по разрешению группы", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "mail", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "group", permissionId: "p3", groupId: "support" }]);
  });

  it("называет прямой и групповой источники вместе", () => {
    const result = calculateAccess(config, { userId: "anna", serviceId: "mail", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([
      { kind: "direct", permissionId: "p4" },
      { kind: "group", permissionId: "p3", groupId: "support" },
    ]);
  });

  it("называет источники нескольких групп", () => {
    const result = calculateAccess(config, { userId: "anna", serviceId: "ledger", at });

    expect(result.sources).toEqual([{ kind: "group", permissionId: "p2", groupId: "accounting" }]);
  });

  it("не даёт доступ без разрешений", () => {
    const result = calculateAccess(config, { userId: "vera", serviceId: "ledger", at });

    expect(result).toEqual({ granted: false, sources: [] });
  });

  it("не берёт разрешения чужих групп и других сервисов", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "unknown", at });

    expect(result.granted).toBe(false);
  });

  it("постоянное разрешение даёт тот же ответ при двух явных моментах", () => {
    const early = calculateAccess(config, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2020-01-01T00:00:00Z"),
    });
    const late = calculateAccess(config, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2040-01-01T00:00:00Z"),
    });

    expect(early).toEqual(late);
  });
});

const interval = {
  startsAt: "2026-03-01T09:00:00.000Z",
  expiresAt: "2026-03-01T18:00:00.000Z",
};

describe("временные разрешения", () => {
  it.each([
    ["08:59", false],
    ["09:00", true],
    ["12:00", true],
    ["18:00", false],
    ["18:01", false],
  ])("проверяет прямое разрешение в %s", (time, granted) => {
    const temporary: Config = {
      ...config,
      permissions: [
        { id: "p5", subject: { type: "user", id: "vera" }, serviceId: "ledger", ...interval },
      ],
    };

    const result = calculateAccess(temporary, {
      userId: "vera",
      serviceId: "ledger",
      at: new Date(`2026-03-01T${time}:00Z`),
    });

    expect(result).toEqual({
      granted,
      sources: granted ? [{ kind: "direct", permissionId: "p5" }] : [],
    });
  });

  it("учитывает временную группу только для участника в пределах срока", () => {
    const temporary: Config = {
      ...config,
      permissions: [
        { id: "p5", subject: { type: "group", id: "support" }, serviceId: "mail", ...interval },
      ],
    };

    const inside = new Date("2026-03-01T12:00:00Z");
    const outside = new Date("2026-03-01T18:00:00Z");
    expect(calculateAccess(temporary, { userId: "boris", serviceId: "mail", at: inside })).toEqual({
      granted: true,
      sources: [{ kind: "group", permissionId: "p5", groupId: "support" }],
    });
    expect(calculateAccess(temporary, { userId: "vera", serviceId: "mail", at: inside })).toEqual({
      granted: false,
      sources: [],
    });
    expect(calculateAccess(temporary, { userId: "boris", serviceId: "mail", at: outside })).toEqual(
      {
        granted: false,
        sources: [],
      },
    );
  });

  it("оставляет постоянный источник после окончания временного", () => {
    const mixed: Config = {
      ...config,
      permissions: [
        ...config.permissions,
        { id: "p5", subject: { type: "user", id: "boris" }, serviceId: "ledger", ...interval },
      ],
    };

    const inside = calculateAccess(mixed, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2026-03-01T12:00:00Z"),
    });
    const outside = calculateAccess(mixed, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2026-03-01T18:00:00Z"),
    });

    expect(inside.sources.map(({ permissionId }) => permissionId)).toEqual(["p1", "p5"]);
    expect(outside).toEqual({ granted: true, sources: [{ kind: "direct", permissionId: "p1" }] });
  });
});

describe("досрочный отзыв", () => {
  it.each([
    ["08:59", false],
    ["09:00", true],
    ["14:59", true],
    ["15:00", false],
    ["15:01", false],
  ])("сохраняет историю прямого разрешения, проверка в %s", (time, granted) => {
    const permission = {
      id: "p5",
      subject: { type: "user" as const, id: "vera" },
      serviceId: "ledger",
      ...interval,
      revokedAt: "2026-03-01T15:00:00.000Z",
    };

    const result = calculateAccess(
      { ...config, permissions: [permission] },
      { userId: "vera", serviceId: "ledger", at: new Date(`2026-03-01T${time}:00Z`) },
    );

    expect(result).toEqual({
      granted,
      sources: granted ? [{ kind: "direct", permissionId: "p5" }] : [],
    });
  });
});

describe("досрочный отзыв при нескольких источниках", () => {
  const revokedAt = "2026-03-01T15:00:00.000Z";
  const before = new Date("2026-03-01T14:59:00Z");
  const boundary = new Date(revokedAt);

  it("оставляет второй прямой и затем групповой источник в прежнем порядке", () => {
    const mixed: Config = {
      ...config,
      permissions: [
        config.permissions[1],
        {
          id: "p5",
          subject: { type: "user", id: "anna" },
          serviceId: "ledger",
          ...interval,
          revokedAt,
        },
        {
          id: "p6",
          subject: { type: "user", id: "anna" },
          serviceId: "ledger",
          startsAt: "2026-03-01T13:00:00.000Z",
          expiresAt: "2026-03-01T17:00:00.000Z",
        },
      ],
    };
    const query = { userId: "anna", serviceId: "ledger" };
    const idsAt = (at: Date) =>
      calculateAccess(mixed, { ...query, at }).sources.map(({ permissionId }) => permissionId);

    expect(idsAt(before)).toEqual(["p5", "p6", "p2"]);
    expect(idsAt(boundary)).toEqual(["p6", "p2"]);
    expect(idsAt(new Date("2026-03-01T17:00:00Z"))).toEqual(["p2"]);
    expect(idsAt(before)).toEqual(["p5", "p6", "p2"]);
  });

  it("исключает отозванный групповой источник у всех участников", () => {
    const mixed: Config = {
      ...config,
      permissions: [
        config.permissions[3],
        {
          id: "p5",
          subject: { type: "group", id: "support" },
          serviceId: "mail",
          ...interval,
          revokedAt,
        },
      ],
    };
    const check = (userId: string, at: Date) =>
      calculateAccess(mixed, { userId, serviceId: "mail", at });

    const group = { kind: "group", permissionId: "p5", groupId: "support" };
    const direct = { kind: "direct", permissionId: "p4" };
    expect(check("anna", before)).toEqual({ granted: true, sources: [direct, group] });
    expect(check("boris", before)).toEqual({ granted: true, sources: [group] });
    expect(check("anna", boundary)).toEqual({ granted: true, sources: [direct] });
    expect(check("boris", boundary)).toEqual({ granted: false, sources: [] });
  });
});

describe("объяснение доступа", () => {
  it.each([
    { time: "08:59", status: "pending", activeIds: ["p2"] },
    { time: "09:00", status: "active", activeIds: ["p6", "p2"] },
    { time: "14:59", status: "active", activeIds: ["p6", "p2"] },
    { time: "15:00", status: "revoked", activeIds: ["p2"] },
    { time: "18:00", status: "revoked", activeIds: ["p2"] },
  ])("использует одни действующие разрешения в $time", ({ time, status, activeIds }) => {
    const mixed: Config = {
      ...config,
      permissions: [
        ...config.permissions,
        {
          id: "p6",
          subject: { type: "user", id: "anna" },
          serviceId: "ledger",
          ...interval,
          revokedAt: "2026-03-01T15:00:00.000Z",
        },
      ],
    };
    const query = {
      userId: "anna",
      serviceId: "ledger",
      at: new Date(`2026-03-01T${time}:00Z`),
    };
    const result = evaluateAccess(mixed, query);
    expect(result.explanation.map(({ source, status }) => [source.permissionId, status])).toEqual([
      ["p6", status],
      ["p2", "active"],
    ]);

    const explained = result.explanation
      .filter(({ status }) => status === "active")
      .map(({ source }) => source.permissionId);
    expect(explained).toEqual(activeIds);
    expect(result.sources.map(({ permissionId }) => permissionId)).toEqual(explained);
    expect(result.granted).toBe(explained.length > 0);
    expect(calculateAccess(mixed, query)).toEqual({
      granted: result.granted,
      sources: result.sources,
    });
  });

  it.each([
    ["08:59", "pending"],
    ["18:00", "expired"],
  ])("объясняет единственный неактивный источник в %s и отказывает в доступе", (time, status) => {
    const temporary: Config = {
      ...config,
      permissions: [
        { id: "p6", subject: { type: "group", id: "support" }, serviceId: "ledger", ...interval },
      ],
    };
    const query = { userId: "boris", serviceId: "ledger", at: new Date(`2026-03-01T${time}:00Z`) };
    const result = evaluateAccess(temporary, query);
    expect(result.explanation.map((item) => [item.source.permissionId, item.status])).toEqual([
      ["p6", status],
    ]);
    expect(result.explanation.filter((item) => item.status === "active")).toEqual([]);
    expect(result.sources).toEqual([]);
    expect(result.granted).toBe(false);
    expect(calculateAccess(temporary, query)).toEqual({ granted: false, sources: [] });
  });
});
