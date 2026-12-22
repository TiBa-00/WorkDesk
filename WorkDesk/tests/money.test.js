// Auslagen / Sonderleistungen: erledigt-Regel, Name und Notiz, Rechnung je Posten (Betrag ÷ Lohn, gerundet zugunsten des Mitarbeiters).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../money.js';

test('Erledigt, sobald der Monat danach abgerechnet ist', () => {
  const e = { id: 'e1' }, st = { reports: [{ employerId: 'e1', year: 2027, month: 2, version: 1, createdAt: '2027-03-01T08:00:00Z' }] };
  const x = { date: '2027-02-11', createdAt: '2027-02-11T10:00:00Z' };
  assert.equal(M.settled(st, e, x), true, 'vor der Abrechnung eingetragen');
  assert.equal(M.settled(st, e, { ...x, createdAt: '2027-03-05T10:00:00Z' }), false, 'nach der Abrechnung eingetragen: offen bis neu abgerechnet');
  assert.equal(M.settled(st, e, { ...x, date: '2027-03-02' }), false, 'März noch nicht abgerechnet');
});

test('Name und Notiz (alte Einträge: Notiz als Name)', () => {
  assert.equal(M.nameOf({ title: 'Druckerei', note: 'Flyer' }), 'Druckerei');
  assert.equal(M.noteOf({ title: 'Druckerei', note: 'Flyer' }), 'Flyer');
  assert.equal(M.nameOf({ description: 'Tanken', note: 'Diesel' }), 'Tanken');
  assert.equal(M.nameOf({ note: 'alt' }), 'alt');
  assert.equal(M.noteOf({ note: 'alt' }), '');
});
