'use strict';

const StripeMock = require('./stripeMock');
const AdyenMock = require('./adyenMock');
const RazorpayMock = require('./razorpayMock');
const PayUMock = require('./payuMock');

function buildRegistry() {
  const connectors = [
    new StripeMock(),
    new AdyenMock(),
    new RazorpayMock(),
    new PayUMock(),
  ];
  const byId = new Map(connectors.map((c) => [c.id, c]));
  return {
    list: () => connectors.slice(),
    get: (id) => byId.get(id) || null,
    setHealth: (id, healthy) => {
      const c = byId.get(id);
      if (c) c.healthy = !!healthy;
    },
  };
}

module.exports = { buildRegistry };
