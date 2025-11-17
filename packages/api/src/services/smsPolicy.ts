import { DateTime } from "luxon";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";

const cap = Number(env.SMS_MAX_PER_DAY || 4);
const [quietStartRaw, quietEndRaw] = (env.QUIET_HOURS_LOCAL || "21:00-08:00").split("-");

function toMinutes(value: string) {
  const [hours, minutes] = value.split(":").map((part) => Number(part));
  return hours * 60 + minutes;
}

const quietStartMin = toMinutes(quietStartRaw);
const quietEndMin = toMinutes(quietEndRaw);

export function getLocalNow(timezone?: string) {
  const zone = timezone && timezone.length ? timezone : "UTC";
  return DateTime.now().setZone(zone);
}

export function isWithinQuietHours(localNow: DateTime) {
  const minutes = localNow.hour * 60 + localNow.minute;
  if (quietStartMin <= quietEndMin) {
    return minutes >= quietStartMin && minutes < quietEndMin;
  }
  return minutes >= quietStartMin || minutes < quietEndMin;
}

export function nextQuietHoursExit(localNow: DateTime) {
  const minutes = localNow.hour * 60 + localNow.minute;
  const target = localNow.set({
    hour: Math.floor(quietEndMin / 60),
    minute: quietEndMin % 60,
    second: 0,
    millisecond: 0
  });
  if (quietStartMin <= quietEndMin) {
    if (minutes < quietEndMin) {
      return target;
    }
    return target.plus({ days: 1 });
  }
  if (minutes < quietEndMin) {
    return target;
  }
  return target.plus({ days: 1 });
}

export function nextQuotaReset(localNow: DateTime) {
  return localNow.plus({ days: 1 }).startOf("day");
}

export async function canSendToday(userId: string, localDayISO: string) {
  const quota = await prisma.smsSendQuota.findUnique({ where: { userId } });
  if (!quota) return true;
  const currentDay = quota.day.toISOString().slice(0, 10);
  if (currentDay !== localDayISO) return true;
  return quota.sent < cap;
}

export async function bumpQuota(userId: string, localDayISO: string) {
  await prisma.$executeRawUnsafe(
    `
      INSERT INTO "sms_send_quota" ("user_id","day","sent")
      VALUES ($1, $2::date, 1)
      ON CONFLICT ("user_id") DO UPDATE
        SET "day" = $2::date,
            "sent" = CASE
              WHEN "sms_send_quota"."day" = $2::date THEN "sms_send_quota"."sent" + 1
              ELSE 1
            END
    `,
    userId,
    localDayISO
  );
}

export async function clearExpiredQuota() {
  const utcToday = DateTime.utc().startOf("day");
  await prisma.smsSendQuota.deleteMany({
    where: {
      day: {
        lt: utcToday.toJSDate()
      }
    }
  });
}
