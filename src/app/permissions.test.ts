import { describe, expect, it, vi } from "vitest";
import { calculateAccess } from "../domain/access";
import { addPermission, removePermission, revokeTemporaryPermission } from "./permissions";
import { seedConfig } from "./seed";

const accessOf = (config: typeof seedConfig, userId: string, serviceId: string) =>
  calculateAccess(config, { userId, serviceId, at: new Date("2026-01-01T00:00:00Z") });

describe("добавление разрешения", () => {
  it("добавляет постоянное разрешение пользователю и не трогает остальные", () => {
    const next = addPermission(seedConfig, { type: "user", id: "vera" }, "ledger");

    expect(next.permissions).toHaveLength(seedConfig.permissions.length + 1);
    expect(next.permissions.slice(0, seedConfig.permissions.length)).toEqual(
      seedConfig.permissions,
    );
    expect(accessOf(next, "vera", "ledger").granted).toBe(true);
  });

  it("добавляет разрешение группе, и доступ получают её участники", () => {
    const next = addPermission(seedConfig, { type: "group", id: "support" }, "ledger");

    expect(accessOf(next, "boris", "ledger").granted).toBe(true);
    expect(accessOf(next, "vera", "ledger").granted).toBe(false);
  });

  it("не создаёт дубль уже выданного разрешения", () => {
    const next = addPermission(seedConfig, { type: "user", id: "anna" }, "ledger");

    expect(next).toEqual(seedConfig);
  });

  it("не мутирует исходную конфигурацию и выдаёт уникальные идентификаторы", () => {
    const before = structuredClone(seedConfig);
    const first = addPermission(seedConfig, { type: "user", id: "vera" }, "ledger");
    const second = addPermission(first, { type: "user", id: "vera" }, "mail");

    expect(seedConfig).toEqual(before);
    const ids = second.permissions.map((permission) => permission.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("удаление разрешения", () => {
  it("убирает только выбранное разрешение", () => {
    const next = removePermission(seedConfig, "p1");

    expect(next.permissions.map((permission) => permission.id)).toEqual(["p2", "p3", "p4", "p5"]);
  });

  it("сохраняет независимый источник доступа того же сотрудника", () => {
    const next = removePermission(seedConfig, "p1");
    const result = accessOf(next, "anna", "ledger");

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "group", permissionId: "p2", groupId: "accounting" }]);
  });

  it("закрывает доступ, когда источник был единственным", () => {
    const next = removePermission(seedConfig, "p3");

    expect(accessOf(next, "boris", "repository").granted).toBe(false);
  });

  it("не меняет конфигурацию при неизвестном идентификаторе", () => {
    expect(removePermission(seedConfig, "missing")).toEqual(seedConfig);
  });
});

describe("досрочный отзыв разрешения", () => {
  const subject = { type: "user" as const, id: "vera" };
  const instant = (hours: number, minutes = 0) =>
    new Date(2026, 2, 1, hours, minutes).toISOString();
  const interval = {
    startsAt: instant(9),
    expiresAt: instant(18),
  };
  const temporary = addPermission(seedConfig, subject, "ledger", interval);
  const moment = "2026-03-01T15:00";
  const revokedPermission = { ...temporary.permissions[5], revokedAt: instant(15) };

  it("сохраняет срок и добавляет момент отзыва только выбранной записи", () => {
    const original = structuredClone(temporary);
    const result = revokeTemporaryPermission(temporary, "p6", moment);

    expect(result).toEqual({
      status: "revoked",
      config: { ...temporary, permissions: [...seedConfig.permissions, revokedPermission] },
    });
    expect(temporary).toEqual(original);
  });

  it.each([
    ["08:59", "outside-interval"],
    ["09:00", "revoked"],
    ["17:59", "revoked"],
    ["18:00", "outside-interval"],
    ["18:01", "outside-interval"],
  ])("проверяет выбранный момент %s относительно исходного интервала", (time, status) => {
    const original = structuredClone(temporary);
    const at = `2026-03-01T${time}`;
    expect(revokeTemporaryPermission(temporary, "p6", at).status).toBe(status);
    expect(temporary).toEqual(original);
  });

  it("закрывает доступ с начала срока при отзыве точно в начало", () => {
    const result = revokeTemporaryPermission(temporary, "p6", "2026-03-01T09:00");
    if (result.status !== "revoked") {
      throw new Error("Отзыв не прошёл");
    }
    const query = { userId: "vera", serviceId: "ledger", at: new Date(instant(9)) };
    expect(calculateAccess(result.config, query)).toEqual({ granted: false, sources: [] });
  });

  it.each(["", "2026-02-30T15:00"])(
    "отклоняет отсутствующую или несуществующую минуту %s",
    (minute) => {
      expect(revokeTemporaryPermission(temporary, "p6", minute)).toEqual({
        status: "invalid-time",
      });
    },
  );

  it("отклоняет пропущенную при переходе на летнее время минуту", () => {
    vi.stubEnv("TZ", "Europe/Berlin");
    try {
      const current = addPermission(seedConfig, subject, "ledger", {
        startsAt: "2026-03-29T00:00:00.000Z",
        expiresAt: "2026-03-29T03:00:00.000Z",
      });
      expect(revokeTemporaryPermission(current, "p6", "2026-03-29T02:30")).toEqual({
        status: "invalid-time",
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("выбирает первое вхождение повторившейся локальной минуты", () => {
    vi.stubEnv("TZ", "Europe/Berlin");
    try {
      const current = addPermission(seedConfig, subject, "ledger", {
        startsAt: "2026-10-25T00:00:00.000Z",
        expiresAt: "2026-10-25T03:00:00.000Z",
      });
      const result = revokeTemporaryPermission(current, "p6", "2026-10-25T02:30");
      if (result.status !== "revoked") {
        throw new Error("Отзыв не прошёл");
      }
      expect(result.config.permissions[5].revokedAt).toBe("2026-10-25T00:30:00.000Z");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each(["p1", "missing"])("отклоняет отзыв постоянной или отсутствующей записи %s", (id) => {
    expect(revokeTemporaryPermission(temporary, id, moment)).toEqual({ status: "not-temporary" });
  });

  it("сохраняет первую дату при повторном отзыве и не выдаёт точный дубль", () => {
    const result = revokeTemporaryPermission(temporary, "p6", moment);
    if (result.status !== "revoked") {
      throw new Error("Отзыв не прошёл");
    }

    for (const minute of ["2026-03-01T14:00", ""]) {
      expect(revokeTemporaryPermission(result.config, "p6", minute)).toEqual({
        status: "already-revoked",
      });
    }
    const query = { userId: "vera", serviceId: "ledger", at: new Date(instant(14, 30)) };
    expect(calculateAccess(result.config, query).sources).toEqual([
      { kind: "direct", permissionId: "p6" },
    ]);
    expect(result.config.permissions[5]).toEqual(revokedPermission);
    expect(addPermission(result.config, subject, "ledger", interval)).toBe(result.config);
    const next = addPermission(result.config, subject, "ledger", {
      ...interval,
      startsAt: instant(16),
    });
    expect(next.permissions.slice(0, -1)).toEqual(result.config.permissions);
    expect(next.permissions.at(-1)).toMatchObject({ id: "p7", startsAt: instant(16) });
    expect(calculateAccess(next, { ...query, at: new Date(instant(15, 30)) }).granted).toBe(false);
    expect(calculateAccess(next, { ...query, at: new Date(instant(16)) }).sources).toEqual([
      { kind: "direct", permissionId: "p7" },
    ]);
  });
});
