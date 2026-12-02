import { Router, type IRouter } from 'express';
import { getRegionalWeatherAt } from './service.js';

export const weatherRouter: IRouter = Router();

// GET /api/weather/current
weatherRouter.get('/weather/current', (_req, res, next) => {
  try {
    res.status(200).json(getRegionalWeatherAt());
  } catch (err) {
    next(err);
  }
});
