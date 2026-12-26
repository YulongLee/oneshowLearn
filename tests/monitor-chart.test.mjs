import assert from 'node:assert/strict';
import test from 'node:test';
import {ceiling, sampleIndex, trace} from '../src/monitor-chart.js';

const identity = value => value;
const draw = values => trace(values.map(value => ({value})), 'value', identity, identity, 40);

test('missing buckets break both the line and the shaded region without dropping zeroes', () => {
  const {line, area, dots} = draw([0, 5, null, 6, 7, undefined]);
  assert.equal(line, 'M0,0L1,5M3,6L4,7');
  assert.equal(area, 'M0,0L1,5L1,40H0ZM3,6L4,7L4,40H3Z');
  assert.deepEqual(dots, [{x:4, y:7}]);
});

test('isolated samples stay visible and no zeroes are invented on a new installation', () => {
  assert.deepEqual(draw([null, undefined, NaN]), {line:'', area:'', dots:[]});
  assert.deepEqual(draw([null, 0, null, null, 7]), {line:'', area:'', dots:[{x:1,y:0},{x:4,y:7}]});
  assert.deepEqual(draw([2, 6, null, 1]).dots, [{x:3,y:1}]);
});

test('chart limits use all visible series, handling idle and multicore samples', () => {
  const series = [{key:'a'}, {key:'b'}];
  assert.equal(ceiling([{a:0,b:null}], series), 1);
  assert.equal(ceiling([{a:30,b:2}], series, 100), 100);
  assert.equal(ceiling([{a:1,b:328,hidden:999}], series), 400);
  assert.equal(ceiling([{a:0.007,b:0.08}], series), 0.08);
});

test('plot coordinates snap to the closest bucket and clamp outside the axes', () => {
  assert.equal(sampleIndex(-0.1, 337), 0);
  assert.equal(sampleIndex(0.5, 337), 168);
  assert.equal(sampleIndex(0.498, 337), 167);
  assert.equal(sampleIndex(1.1, 337), 336);
  assert.equal(sampleIndex(1, 1), 0);
});
