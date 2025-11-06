import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

declare module "express-serve-static-core" {
  interface Request {
    user?: {
      sub: string;
      email?: string;
      [key: string]: unknown;
    };
  }
}

function verifyWithSecrets(token: string) {
  let decoded: jwt.JwtPayload | string | null = null;
  for (const secret of env.JWT_SECRETS) {
    try {
      decoded = jwt.verify(token, secret);
      break;
    } catch (error) {
      // try the next secret
    }
  }
  return typeof decoded === "object" ? decoded : null;
}

export function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header) {
    res.status(401).json({ error: "Missing Authorization header" });
    return;
  }

  const [, token] = header.split(" ");
  if (!token) {
    res.status(401).json({ error: "Malformed Authorization header" });
    return;
  }

  const decoded = verifyWithSecrets(token);
  if (!decoded) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }

  req.user = {
    sub: decoded.sub as string,
    email: decoded.email as string | undefined
  };

  next();
}
