import { Router } from 'express';
import type { Request, Response } from 'express';
import { goalSelectionSchema } from '@eat2goal/shared';
import { ProfileModel } from '../../models/Profile.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import type { GoalParser } from '../../services/goal/GoalParser.js';
import { parseBody } from '../admin/validateBody.js';
import { z } from 'zod';

export interface ProfileRouterOptions {
  jwtSecret: string;
  goalParser: GoalParser;
}

const customGoalRequestSchema = z.object({
  text: z.string().min(1).max(500),
  currentWeightKg: z.number().positive().optional(),
});

export function createProfileRouter({ jwtSecret, goalParser }: ProfileRouterOptions): Router {
  const router = Router();
  const auth = requireAuth(jwtSecret);

  // POST /profile/custom-goal â€” parse a free-text goal
  router.post('/custom-goal', auth, (req: Request, res: Response, next) => {
    try {
      const { text, currentWeightKg } = parseBody(customGoalRequestSchema, req.body);
      const result = goalParser.parse(text, currentWeightKg);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/goals â€” save selected goals to profile
  router.put('/goals', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const goals = parseBody(goalSelectionSchema, req.body);

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        {
          userId,
          mainGoal: goals.mainGoal,
          addOns: goals.addOns,
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

      res.json(toProfileDto(profile));
    } catch (err) {
      next(err);
    }
  });

  // GET /profile
  router.get('/', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const profile = await ProfileModel.findOne({ userId });

      if (!profile) {
        throw new ApiError(404, 'NOT_FOUND', 'Profile not found');
      }

      res.json(toProfileDto(profile));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function toProfileDto(p: {
  userId: { toString(): string };
  mainGoal: string;
  addOns: string[];
  targetWeightKg?: number;
  targetDate?: Date;
}) {
  return {
    userId: p.userId.toString(),
    mainGoal: p.mainGoal,
    addOns: p.addOns,
    targetWeightKg: p.targetWeightKg,
    targetDate: p.targetDate?.toISOString(),
  };
}

