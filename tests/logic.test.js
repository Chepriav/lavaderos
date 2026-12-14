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


test('la vista mensual muestra el último contador acumulado del mes por línea', () => {
  const monthReadings = {
    '2026-12-14': {
      tb4: { final: 10 },
      tb6: { final: 20 },
      b1: { final: 105 },
      b1o: { final: 210 },
      a2: { final: 303 },
      a2f: { final: 405 },
      a2t: { final: 503 },
      bay: { final: 607 },
    },
    '2026-12-20': {
      tb4: { final: 15 },
      tb6: { final: 28 },
      b1: { final: 111 },
      b1o: { final: 214 },
      a2: { final: 308 },
      a2f: { final: 409 },
      a2t: { final: 508 },
      bay: { final: 610 },
    },
  };
  const timeline = L.buildTimeline(monthReadings, settings);
  const { per } = L.monthView(monthReadings, settings, timeline, 2026, 11);

  assert.equal(per.tb4.contador, 15, 'programa 4 €: último contador del mes');
  assert.equal(per.tb6.contador, 28, 'programa 6 €: último contador del mes');
  assert.equal(per.b1.contador, 111, 'contador de monedas del box');
  assert.equal(per.b1o.contador, 214, 'contador de tarjeta del box');
  assert.equal(per.a2.contador, 308, 'contador de monedas del aspirador');
  assert.equal(per.a2f.contador, 409, 'contador de fichas del aspirador');
  assert.equal(per.a2t.contador, 508, 'contador de tarjeta del aspirador');
  assert.equal(per.bay.contador, 610, 'contador de bayetas');
});
