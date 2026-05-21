'use strict';

const num = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const config = {
  port: num(process.env.PORT, 8080),
  logLevel: process.env.LOG_LEVEL || 'info',
  routing: {
    successRateFloor: num(process.env.ROUTING_SUCCESS_RATE_FLOOR, 0.90),
    windowMinutes: num(process.env.ROUTING_WINDOW_MINUTES, 5),
    minSamples: num(process.env.ROUTING_MIN_SAMPLES, 20),
  },
};

module.exports = config;
