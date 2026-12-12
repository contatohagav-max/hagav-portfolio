import assert from 'node:assert/strict';
import { cadenceFrom, candidateFromResult, fonteFor, scoreResult } from './runner.mjs';

assert.equal(cadenceFrom({ metricas: { cadencia_minutos: 30 } }), 30);
assert.equal(cadenceFrom({ metricas: { cadencia_minutos: 45 } }), 180);
assert.equal(fonteFor('https://www.threads.net/@hagav'), 'threads');
assert.equal(fonteFor('https://www.workana.com/job/editor-de-video'), 'workana');

const result = {
  title: 'Procuro editor de vídeo para lançamento',
  content: 'Estamos contratando editor de vídeo para uma mentoria. Contato: contato@exemplo.com',
  url: 'https://example.com/projeto',
  published_date: '2026-12-12T10:00:00Z',
};

const score = scoreResult(result, 'editor de vídeo contratação');
assert.ok(score.score >= 55);
assert.equal(score.email, 'contato@exemplo.com');

const candidate = candidateFromResult(result, { fonte: 'google', query: 'editor de vídeo contratação' });
assert.ok(candidate);
assert.equal(candidate.email, 'contato@exemplo.com');
assert.equal(candidate.canal, 'email');
assert.equal(candidate.fonte, 'google');

console.log('prospeccao runner tests passed');
