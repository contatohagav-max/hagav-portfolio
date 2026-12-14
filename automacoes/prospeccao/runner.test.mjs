import assert from 'node:assert/strict';
import { applyNicheQuota, buildQueryPlan, cadenceFrom, candidateFromResult, extractInstagram, extractWhatsapp, fonteFor, scoreResult } from './runner.mjs';

assert.equal(cadenceFrom({ metricas: { cadencia_minutos: 30 } }), 30);
assert.equal(cadenceFrom({ metricas: { cadencia_minutos: 45 } }), 180);
assert.equal(fonteFor('https://www.threads.net/@hagav'), 'threads');
assert.equal(fonteFor('https://www.workana.com/job/editor-de-video'), 'workana');
assert.equal(fonteFor('https://www.facebook.com/ads/library/?id=123'), 'meta_ads');
assert.equal(fonteFor('https://www.facebook.com/creator.page'), 'facebook');
assert.equal(fonteFor('https://www.reddit.com/r/empreendedorismo/comments/abc'), 'reddit');
assert.equal(fonteFor('https://www.tiktok.com/@creator'), 'tiktok');
assert.equal(extractInstagram('https://www.instagram.com/p/ABC123/'), '');
assert.equal(extractInstagram('https://www.instagram.com/teacher.paula/'), 'teacher.paula');
assert.equal(extractWhatsapp('WhatsApp: +55 (11) 99999-9999'), '5511999999999');

const queryOnly = scoreResult({ title: 'Instagram', content: '', url: 'https://www.instagram.com/p/ABC123/' });
assert.equal(queryOnly.score, 0, 'termos de consulta nao podem pontuar resultado vazio');

const result = {
  title: 'Procuro editor de vídeo para lançamento',
  content: 'Estamos contratando editor de vídeo para uma mentoria. Contato: contato@exemplo.com',
  url: 'https://example.com/projeto',
  published_date: '2026-12-12T10:00:00Z',
};

const score = scoreResult(result, 'editor de vídeo contratação');
assert.ok(score.score >= 55);
assert.equal(score.email, 'contato@exemplo.com');

const candidate = candidateFromResult(result, { fonte: 'google', query: 'editor de vídeo contratação', nicho: 'Infoprodutores e mentores' });
assert.ok(candidate);
assert.equal(candidate.email, 'contato@exemplo.com');
assert.equal(candidate.canal, 'outro', 'o rascunho permanece manual mesmo quando ha email');
assert.equal(candidate.fonte, 'google');
assert.equal(candidate.mensagens.length, 1);
assert.match(candidate.mensagens[0].corpo, /R\$ 30 e R\$ 120/);

const instagramCandidate = candidateFromResult({
  title: 'Dra. Paula | Instagram',
  content: 'Medica dermatologista. Conteudo de Reels sobre skincare, consultas e cursos. Lista de espera aberta.',
  url: 'https://www.instagram.com/dra.paula.dermato/',
  published_date: '2026-12-10T10:00:00Z',
}, { fonte: 'instagram', nicho: 'Medicina e saude' });
assert.ok(instagramCandidate);
assert.equal(instagramCandidate.instagram, 'dra.paula.dermato');
assert.equal(instagramCandidate.nicho, 'Medicina e saúde');
assert.equal(instagramCandidate.canal, 'instagram');
assert.ok(instagramCandidate.mensagens[0].corpo.includes('Dra. Paula'));

const professionalCandidate = candidateFromResult({
  title: 'Dra. Marina | Dermatologia',
  content: 'Medica dermatologista. Consultas e procedimentos com agendamento pelo perfil.',
  url: 'https://www.instagram.com/dra.marina.dermato/',
}, { fonte: 'instagram', nicho: 'Medicina e saude' });
assert.ok(professionalCandidate, 'perfil profissional com oferta e perfil publico deve ser revisavel');

const withoutEvidence = candidateFromResult({
  title: 'Instagram', content: 'Perfil público no Instagram', url: 'https://www.instagram.com/p/ABC123/',
}, { fonte: 'instagram', query: 'curso online mentoria reels' });
assert.equal(withoutEvidence, null, 'nao criar prospect a partir apenas do texto da busca');

const queryPlan = buildQueryPlan(1, 'procurar psicologos com curso online');
assert.equal(queryPlan.length, 10);
assert.equal(new Set(queryPlan.slice(0, 8).map((item) => item.nicho)).size, 8);
assert.equal(queryPlan[0].fonte, 'instagram');
assert.ok(queryPlan[9].custom);
assert.match(queryPlan[9].query, /procurar psicologos/);
assert.equal(buildQueryPlan(2)[0].fonte, 'web');

const limited = applyNicheQuota([
  { nicho: 'Medicina', score: 90 },
  { nicho: 'Medicina', score: 80 },
  { nicho: 'Psicologia', score: 75 },
], 1);
assert.equal(limited.length, 2);
assert.deepEqual(limited.map((item) => item.nicho), ['Medicina', 'Psicologia']);

console.log('prospeccao runner tests passed');
