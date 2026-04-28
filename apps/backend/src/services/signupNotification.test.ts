import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendgridMock = vi.hoisted(() => ({
  send: vi.fn(),
  setApiKey: vi.fn(),
}));

vi.mock("@sendgrid/mail", () => ({
  default: {
    send: sendgridMock.send,
    setApiKey: sendgridMock.setApiKey,
  },
}));

import {
  notifyNewAccountSignup,
  resolveSignupNotificationRecipients,
} from "./signupNotification";

const ORIGINAL_ENV = { ...process.env };

describe("signup notification email", () => {
  beforeEach(() => {
    sendgridMock.send.mockReset();
    sendgridMock.send.mockResolvedValue(undefined);
    sendgridMock.setApiKey.mockReset();
    process.env = {
      ...ORIGINAL_ENV,
      MAIL_FROM_EMAIL: "hello@verami.app",
      MAIL_FROM_NAME: "Verami Team",
      SIGNUP_NOTIFICATION_TEST_SEND: "1",
    };
    delete process.env.SIGNUP_NOTIFICATION_EMAILS;
    delete process.env.ADMIN_SIGNUP_NOTIFICATION_EMAILS;
    delete process.env.ADMIN_EMAILS;
    delete process.env.ADMIN_EMAIL;
    delete process.env.SENDGRID_API_KEY;
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("resolves explicit signup recipients and admin fallbacks without duplicates", () => {
    process.env.SIGNUP_NOTIFICATION_EMAILS = "Owner@example.com, invalid-entry, owner@example.com";
    process.env.ADMIN_SIGNUP_NOTIFICATION_EMAILS = "ops@example.com";
    process.env.ADMIN_EMAILS = "admin@example.com,ops@example.com";

    expect(resolveSignupNotificationRecipients()).toEqual([
      "owner@example.com",
      "ops@example.com",
      "admin@example.com",
    ]);
  });

  it("does not send when SendGrid or recipients are not configured", async () => {
    process.env.SENDGRID_API_KEY = "test-sendgrid";

    await expect(
      notifyNewAccountSignup({
        email: "new@example.com",
        userId: "user-1",
        source: "email_verification_request",
      }),
    ).resolves.toBe(false);

    process.env.SIGNUP_NOTIFICATION_EMAILS = "owner@example.com";
    delete process.env.SENDGRID_API_KEY;

    await expect(
      notifyNewAccountSignup({
        email: "new@example.com",
        userId: "user-1",
        source: "email_verification_request",
      }),
    ).resolves.toBe(false);

    expect(sendgridMock.send).not.toHaveBeenCalled();
  });

  it("never sends during tests unless explicitly enabled", async () => {
    delete process.env.SIGNUP_NOTIFICATION_TEST_SEND;
    process.env.SENDGRID_API_KEY = "test-sendgrid";
    process.env.SIGNUP_NOTIFICATION_EMAILS = "owner@example.com";

    await expect(
      notifyNewAccountSignup({
        email: "new@example.com",
        userId: "user-1",
        source: "email_verification_complete",
      }),
    ).resolves.toBe(false);

    expect(sendgridMock.send).not.toHaveBeenCalled();
  });

  it("sends a nonblocking admin notice for a new account", async () => {
    process.env.SENDGRID_API_KEY = "test-sendgrid";
    process.env.SIGNUP_NOTIFICATION_EMAILS = "owner@example.com";
    process.env.SIGNUP_NOTIFICATION_ADMIN_URL = "https://intake.verami.app/admin";
    const createdAt = new Date("2026-04-28T12:00:00.000Z");

    await expect(
      notifyNewAccountSignup({
        email: "NewUser@Example.com",
        userId: "user-1",
        source: "otp_verification",
        createdAt,
      }),
    ).resolves.toBe(true);

    expect(sendgridMock.setApiKey).toHaveBeenCalledWith("test-sendgrid");
    expect(sendgridMock.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["owner@example.com"],
        subject: "New Verami account signup",
        text: expect.stringContaining("Email: newuser@example.com"),
        html: expect.stringContaining("newuser@example.com"),
      }),
    );
  });

  it("logs and resolves false when SendGrid rejects the notice", async () => {
    process.env.SENDGRID_API_KEY = "test-sendgrid";
    process.env.SIGNUP_NOTIFICATION_EMAILS = "owner@example.com";
    sendgridMock.send.mockRejectedValueOnce(new Error("send failed"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await expect(
      notifyNewAccountSignup({
        email: "new@example.com",
        userId: "user-1",
        source: "bearer_auth",
      }),
    ).resolves.toBe(false);

    expect(warn).toHaveBeenCalledWith(
      "[signup-notification] failed to send new signup notice",
      expect.objectContaining({ source: "bearer_auth", userId: "user-1" }),
    );
    warn.mockRestore();
  });
});
