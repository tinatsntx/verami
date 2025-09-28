import express from "express";
import jwt from "jsonwebtoken";
import sg from "@sendgrid/mail";
import rateLimit from "express-rate-limit";

sg.setApiKey(process.env.SENDGRID_API_KEY || "");

const EMAIL_JWT_SECRET = process.env.EMAIL_JWT_SECRET || "dev-secret";
const MAIL_FROM = process.env.MAIL_FROM || "no-reply@verami.app";
const BASE = process.env.VERIFY_BASE_URL || "https://www.verami.app";

const verifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });

// TODO: replace with your DB. This is an in-memory placeholder.
type User = { email: string; verified: boolean };
const users = new Map<string, User>();
const getUser = (email: string): User => users.get(email) ?? { email, verified: false };
const saveUser = (u: User) => users.set(u.email, u);

export function mountEmailRoutes(app: express.Express) {
  // Request verification email
  app.post("/api/auth/request-email", verifyLimiter, express.json(), async (req, res) => {
    const { email } = req.body || {};
    if (typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: "valid_email_required" });
    }

    const user = getUser(email);
    saveUser(user);

    const token = jwt.sign({ sub: email, purpose: "email-verify" }, EMAIL_JWT_SECRET, {
      expiresIn: "15m",
    });

    const url = `${BASE}/api/auth/verify?token=${encodeURIComponent(token)}`;
    const html = `
        <div style="font-family:Inter,system-ui,sans-serif">
          <h2 style="margin:0 0 12px">Verify your email</h2>
          <p>Click the button below to confirm <b>${email}</b> on Verami.</p>
          <p><a href="${url}" style="display:inline-block;padding:12px 18px;background:#4F46E5;color:#fff;text-decoration:none;border-radius:8px">Verify Email</a></p>
          <p style="color:#6B7280;font-size:14px">If the button doesn't work, paste this link into your browser:<br>${url}</p>
        </div>
      `;

    try {
      await sg.send({ to: email, from: MAIL_FROM, subject: "Verify your email • Verami", html });
      res.json({ ok: true });
    } catch (err: any) {
      console.error(err?.response?.body || err);
      res.status(500).json({ error: "send_failed" });
    }
  });

  // Verify token and mark user verified
  app.get("/api/auth/verify", (req, res) => {
    const { token } = req.query as { token?: string };
    try {
      const payload = jwt.verify(String(token), EMAIL_JWT_SECRET) as any;
      if (payload.purpose !== "email-verify") throw new Error("bad purpose");
      const email = String(payload.sub);
      const user = getUser(email);
      user.verified = true;
      saveUser(user);
      return res.redirect("/intake/account?verified=1");
    } catch {
      return res.redirect("/intake/account?verified=0");
    }
  });
}
