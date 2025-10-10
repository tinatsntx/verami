// file: src/middleware/requireState.ts
import createError from 'http-errors';
import type { NextFunction, Request, Response } from 'express';
import type { UserState } from '@prisma/client';

export const requireState =
  (...states: UserState[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(createError(401, 'Unauthorized'));
    }
    if (!states.includes(req.user.state)) {
      return next(
        createError(403, 'Forbidden', {
          code: 'requires_state',
          details: { required: states }
        })
      );
    }
    return next();
  };
