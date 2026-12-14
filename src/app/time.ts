import { isWithinPermissionInterval } from "../domain/access";
import type { Permission, PermissionInterval } from "../domain/model";

const utcMinutePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::00(?:\.000)?)?Z$/;
const localMinutePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export const formatLocalMinute = (date: Date): string => {
  const pad = (part: number) => String(part).padStart(2, "0");
  const year = String(date.getFullYear()).padStart(4, "0");
  const day = [year, pad(date.getMonth() + 1), pad(date.getDate())].join("-");
  const minute = [pad(date.getHours()), pad(date.getMinutes())].join(":");
  return `${day}T${minute}`;
};

export const parseLocalMinute = (value: string): Date | null => {
  if (!localMinutePattern.test(value)) {
    return null;
  }
  const date = new Date(value);
  return formatLocalMinute(date) === value ? date : null;
};

export const readLocalInterval = (
  startsAt: string,
  expiresAt: string,
): PermissionInterval | undefined | null => {
  if (startsAt === "" && expiresAt === "") {
    return undefined;
  }
  const start = parseLocalMinute(startsAt);
  const end = parseLocalMinute(expiresAt);
  return start && end && start < end
    ? { startsAt: start.toISOString(), expiresAt: end.toISOString() }
    : null;
};

export const formatPermissionDate = (value: string, withOffset = false): string => {
  const date = new Date(value);
  const local = formatLocalMinute(date).replace("T", " ");
  if (!withOffset) {
    return local;
  }
  const offset = -date.getTimezoneOffset();
  const absolute = Math.abs(offset);
  const hours = String(Math.floor(absolute / 60)).padStart(2, "0");
  const minutes = String(absolute % 60).padStart(2, "0");
  return `${local} UTC${offset >= 0 ? "+" : "-"}${hours}:${minutes}`;
};

export const formatPermissionInterval = (
  { startsAt, expiresAt }: Permission,
  withOffset = false,
): string | null => {
  if (startsAt === undefined) {
    return null;
  }
  return `${formatPermissionDate(startsAt, withOffset)} — ${formatPermissionDate(expiresAt, withOffset)}`;
};

const parseUtcMinute = (value: unknown): Date | null => {
  if (typeof value !== "string" || !utcMinutePattern.test(value)) {
    return null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 16) === value.slice(0, 16)
    ? date
    : null;
};

export const readStoredInterval = (
  startsAt: unknown,
  expiresAt: unknown,
): PermissionInterval | undefined | null => {
  if (startsAt === undefined && expiresAt === undefined) {
    return undefined;
  }
  const start = parseUtcMinute(startsAt);
  const end = parseUtcMinute(expiresAt);
  return start && end && start < end
    ? { startsAt: start.toISOString(), expiresAt: end.toISOString() }
    : null;
};

export const readStoredRevocation = (
  interval: PermissionInterval,
  value: unknown,
): string | null => {
  const at = parseUtcMinute(value);
  return at && isWithinPermissionInterval(interval, at.getTime()) ? at.toISOString() : null;
};
