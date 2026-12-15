import { Router } from 'express';
import type { HydratedDocument } from 'mongoose';
import {
  portionMeasureInputSchema,
  portionMeasureUpdateSchema,
  type PortionMeasure,
} from '@eat2goal/shared';
import { PortionMeasureModel, type PortionMeasureDocument } from '../../models/PortionMeasure.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { paginationQuerySchema, parseQuery } from './pagination.js';
import { parseBody } from './validateBody.js';

export const adminPortionMeasuresRouter = Router();
adminPortionMeasuresRouter.param('id', validateObjectIdParam);

function toPortionMeasureDto(doc: HydratedDocument<PortionMeasureDocument>): PortionMeasure {
  return {
    id: doc._id.toString(),
    name: doc.name,
    grams: doc.grams,
    ml: doc.ml,
    measured: doc.measured,
  };
}

async function findPortionMeasureOrFail(
  id: string,
): Promise<HydratedDocument<PortionMeasureDocument>> {
  const doc = await PortionMeasureModel.findById(id);
  if (!doc) {
    throw new ApiError(404, 'NOT_FOUND', `Portion measure "${id}" was not found`);
  }

  return doc;
}

adminPortionMeasuresRouter.get('/portion-measures', async (req, res, next) => {
  try {
    const { page, pageSize, q } = parseQuery(paginationQuerySchema, req.query);
    const filter = q ? { $text: { $search: q } } : {};

    const [docs, total] = await Promise.all([
      PortionMeasureModel.find(filter)
        .sort({ name: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize),
      PortionMeasureModel.countDocuments(filter),
    ]);

    res.json({ items: docs.map(toPortionMeasureDto), page, pageSize, total });
  } catch (error) {
    next(error);
  }
});

adminPortionMeasuresRouter.post('/portion-measures', async (req, res, next) => {
  try {
    const input = parseBody(portionMeasureInputSchema, req.body);
    const doc = await PortionMeasureModel.create(input);
    res.status(201).json(toPortionMeasureDto(doc));
  } catch (error) {
    next(error);
  }
});

adminPortionMeasuresRouter.get('/portion-measures/:id', async (req, res, next) => {
  try {
    const doc = await findPortionMeasureOrFail(req.params.id);
    res.json(toPortionMeasureDto(doc));
  } catch (error) {
    next(error);
  }
});

adminPortionMeasuresRouter.patch('/portion-measures/:id', async (req, res, next) => {
  try {
    const update = parseBody(portionMeasureUpdateSchema, req.body);
    const doc = await findPortionMeasureOrFail(req.params.id);
    doc.set(update);
    await doc.save();
    res.json(toPortionMeasureDto(doc));
  } catch (error) {
    next(error);
  }
});

adminPortionMeasuresRouter.delete('/portion-measures/:id', async (req, res, next) => {
  try {
    const doc = await findPortionMeasureOrFail(req.params.id);
    await doc.deleteOne();
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});
