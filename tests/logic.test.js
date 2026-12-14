const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const date = '2026-12-14';
const settings = {
  iniciales: {
    tb4: 0,
    b1: 100,
    b1o: 200,
    a2: 300,
    a2f: 400,
    a2t: 500,
    bay: 600,
  },
  reales: {},
};
const readings = {
  [date]: {
    tb4: { final: 10 },
    b1: { final: 105 },
    b1o: { final: 210 },
    a2: { final: 303 },
    a2f: { final: 405 },
    a2t: { final: 503 },
    bay: { final: 607 },
  },
};

test('el resumen diario excluye las fichas de la recaudación y cuadra los totales', () => {
  const timeline = L.buildTimeline(readings, settings);
  const { tot } = L.dayView(readings, settings, timeline, date);

  assert.equal(tot.fichas, 5, 'las fichas siguen contabilizadas por separado');
  assert.equal(tot.efectivo, 55);
  assert.equal(tot.tarjeta, 13);
  assert.equal(tot.total, 68);
  assert.equal(tot.total, tot.efectivo + tot.tarjeta);
  assert.equal(tot.tuneles, 40);
  assert.equal(tot.boxes, 15);
  assert.equal(tot.aspiradores, 13, 'incluye efectivo y tarjeta, pero no fichas');
  assert.equal(tot.efectivoBoxes, 5);
  assert.equal(tot.efectivoAspiradores, 3); // Las bayetas tienen su propio KPI.
  assert.equal(tot.orainBoxes, 10);
  assert.equal(tot.orainAspiradores, 3);
  assert.equal(tot.bayetas, 7);
});

test('el resumen mensual también excluye las fichas de los totales', () => {
  const timeline = L.buildTimeline(readings, settings);
  const { tot } = L.monthView(readings, settings, timeline, 2026, 11);

  assert.equal(tot.fichas, 5);
  assert.equal(tot.efectivo, 55);
  assert.equal(tot.tarjeta, 13);
  assert.equal(tot.total, 68);
  assert.equal(tot.total, tot.efectivo + tot.tarjeta);
  assert.equal(tot.aspiradores, 13);
});
