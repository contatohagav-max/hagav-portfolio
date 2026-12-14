import assert from 'node:assert/strict';
import {
  applyNicheQuota,
  buildQueryPlan,
  buildYouTubeQueryPlan,
  cadenceFrom,
  candidateFromResult,
  extractInstagram,
  extractWhatsapp,
  fonteFor,
  scoreResult,
  searchYouTube,
  summarizePrecheck,
  apiFailureMessage,
} from './runner.mjs';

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
assert.equal(queryOnly.score, 0, 'termos da consulta nao pontuam resultado sem evidencias');
assert.equal(queryOnly.qualification, false);

const highSignalResult = {
  title: 'Dra. Paula | Dermatologia, clínica e cursos',
  content: 'Médica dermatologista com clínica própria. Publica Reels toda semana, divulga curso online com turma aberta e mentoria com acompanhamento contínuo. Campanha de tráfego pago ativa. Contato comercial: contato@clinicapaula.com.br',
  url: 'https://www.instagram.com/dra.paula.dermato/',
  published_date: new Date().toISOString(),
};
const score = scoreResult(highSignalResult);
assert.ok(score.score >= 65);
assert.equal(score.qualification, true);
assert.equal(score.factors.capacidade_financeira, 25);
assert.equal(score.factors.potencial_recorrente, 20);
assert.equal(score.email, 'contato@clinicapaula.com.br');

const followerCountMustNotChangeScore = scoreResult({
  ...highSignalResult,
  content: `${highSignalResult.content} 2 milhões de seguidores`,
});
assert.equal(followerCountMustNotChangeScore.score, score.score, 'seguidores nao representam capacidade financeira');
assert.equal(followerCountMustNotChangeScore.factors.capacidade_financeira, score.factors.capacidade_financeira);

const candidate = candidateFromResult(highSignalResult, {
  fonte: 'web', provider: 'tavily', query: 'dermatologia curso reels', nicho: 'Medicina e saúde',
});
assert.ok(candidate);
assert.equal(candidate.email, 'contato@clinicapaula.com.br');
assert.equal(candidate.fonte, 'instagram', 'origem deve vir do dominio real, nao do nome da consulta');
assert.equal(candidate.canal, 'instagram');
assert.equal(candidate.sinais.qualificacao.pontuacao, candidate.score);
assert.equal(candidate.sinais.qualificacao.capacidade_de_pagar_2000_comprovada, false);
assert.equal(candidate.sinais.oportunidade.servico_recomendado, 'Criativos de campanha e vídeos de lançamento');
assert.match(candidate.mensagens[0].corpo, /recorrente/);
assert.match(candidate.mensagens[0].corpo, /Dermatologia, clínica e cursos/);
assert.match(candidate.resumo, /não é comprovado/);

const creatorCandidate = candidateFromResult({
  title: 'Canal de culinária com cursos online',
  content: 'Marca própria de gastronomia com loja online, curso online, turma aberta, Reels semanais, anúncios ativos e programa recorrente.',
  url: 'https://www.instagram.com/cozinha.da.ana/',
}, { provider: 'tavily', nicho: 'Empresários e especialistas' });
assert.equal(creatorCandidate?.perfil, 'criador');

const agencyPage = {
  title: 'Marketing e Tráfego Pago para Clínicas | Anúncios GO',
  content: 'A Anúncios GO estrutura campanhas Google Ads e Meta Ads para clínicas. Empresa brasileira de gestão de tráfego pago para clínicas e consultórios.',
  url: 'https://anunciosgo.com.br/marketing-clinicas',
};
assert.equal(scoreResult(agencyPage).qualification, false, 'agencia oferecendo marketing nao deve virar comprador');
assert.equal(candidateFromResult(agencyPage, { provider: 'tavily', nicho: 'Medicina e saúde' }), null);

const marketingConsultancy = {
  title: 'LCL Consultoria | Conteúdo para profissionais e empresas',
  content: 'Consultoria de marketing para profissionais e empresas. Publica Reels semanalmente, oferece programas e mantém campanhas de anúncios ativas. Instagram: @lclconsultoria.',
  url: 'https://www.instagram.com/lclconsultoria/',
};
assert.equal(scoreResult(marketingConsultancy).qualification, false, 'consultoria que vende marketing e conteudo nao e compradora elegivel');
assert.equal(candidateFromResult(marketingConsultancy, { provider: 'tavily', nicho: 'Empresários e especialistas' }), null);

const editorialSubdomain = {
  title: 'Erros em Marketing que reduzem suas vendas',
  content: 'Empresa de cursos profissionais com matrículas abertas, vídeos semanais, mentoria e campanhas de anúncios ativas.',
  url: 'https://blog.mestres.app/erros-em-marketing',
};
assert.equal(scoreResult(editorialSubdomain).qualification, false, 'artigo em subdominio editorial nao deve virar lead');

const eventListing = {
  title: 'Congresso de Negócios e Marketing Digital',
  content: 'Especialista com curso online, turma aberta, Reels semanais, anúncios ativos, programa de mentoria e acompanhamento recorrente. Instagram: https://www.instagram.com/especialista.teste/.',
  url: 'https://www.sympla.com.br/evento/congresso-de-negocios/12345',
};
assert.equal(scoreResult(eventListing).qualification, false, 'evento deve ser fonte de descoberta, nao identidade de lead');
assert.equal(candidateFromResult(eventListing, { provider: 'tavily', nicho: 'Infoprodutores' }), null);

const siteVendor = {
  title: 'Brasil Advogados | Página profissional web para advogados',
  content: 'Criação de sites profissionais para advogados. Nossa equipe vende páginas profissionais web para escritórios de advocacia.',
  url: 'https://brasiladvogadosweb.example.com/',
};
assert.equal(scoreResult(siteVendor).qualification, false, 'fornecedor de sites para advogados nao deve ser comprador');

const editorialLead = {
  title: 'Como usar Instagram e TikTok para atrair alunos',
  content: 'Escola de cursos profissionalizantes com vídeos semanais e matrículas abertas.',
  url: 'https://example.com/blog/atrair-alunos',
};
assert.equal(scoreResult(editorialLead).qualification, false, 'artigo de blog nao deve ser tratado como lead');

const vagueEditorMention = scoreResult({
  title: 'Curso de edição de vídeo para iniciantes',
  content: 'Curso de edição de vídeo com aulas gravadas e certificado.',
  url: 'https://example.com/curso-de-edicao-de-video',
});
assert.equal(vagueEditorMention.signals.activeDemand, false, 'mencionar edição não significa procurar editor');
assert.equal(vagueEditorMention.qualification, false);

const lowSignal = candidateFromResult({
  title: 'Instagram',
  content: 'Perfil público no Instagram, 2 milhões de seguidores.',
  url: 'https://www.instagram.com/p/ABC123/',
}, { provider: 'tavily', query: 'curso online mentoria reels', nicho: 'Infoprodutores' });
assert.equal(lowSignal, null, 'nao promover perfil sem evidencias comerciais e recorrentes');

const webResult = candidateFromResult({
  title: 'Instituto de formação profissional com cursos online',
  content: 'Escola profissionalizante e empresa com matrículas abertas, curso online e mentoria. Publica vídeos semanais e tem campanha de tráfego pago ativa. Contato: vendas@instituto-exemplo.com.br',
  url: 'https://instituto-exemplo.com.br/cursos',
  published_date: new Date().toISOString(),
}, { fonte: 'instagram', provider: 'tavily', query: 'curso profissionalizante', nicho: 'Cursos profissionalizantes' });
assert.equal(webResult?.fonte, 'web', 'nao rotular site como Instagram por causa da consulta');

const queryPlan = buildQueryPlan(1, 'buscar dermatologistas com curso online');
assert.equal(queryPlan.length, 23, '10 nichos com Instagram dedicado, 10 buscas gerais, 2 extras e 1 pedido customizado');
assert.equal(new Set(queryPlan.slice(0, 20).filter((item) => item.angle === 'instagram_profile').map((item) => item.nicho)).size, 10);
assert.ok(queryPlan[22].custom);
assert.match(queryPlan[22].query, /buscar dermatologistas/);
assert.notEqual(buildQueryPlan(1)[1].query, buildQueryPlan(2)[1].query, 'rotacao muda o angulo da busca web');

const expansion = buildQueryPlan(1, '', { expansionNiches: ['Medicina e saúde'] }).filter((item) => item.expansion);
assert.equal(expansion.length, 1);
assert.notEqual(expansion[0].query, buildQueryPlan(1)[0].query, 'expansao usa consulta diferente da primeira passada');
assert.equal(buildYouTubeQueryPlan(1).provider, 'youtube_data_api');
assert.match(buildYouTubeQueryPlan(1).query, /Brasil/);
await assert.rejects(searchYouTube('medicos', ''), /YOUTUBE_API_KEY ausente/);

assert.deepEqual(summarizePrecheck([
  { novo: true, dedupe_key: 'site:a.com' },
  { novo: false, dedupe_key: 'ig:existing', ja_prospectado: { id: 'p1', status: 'novo' } },
  { novo: false, dedupe_key: 'crm:1', ja_no_crm: true },
  { novo: false, dedupe_key: 'suppressed:1', descadastrado: true },
  { novo: false, dedupe_key: null },
]), {
  elegiveis_novos: 1,
  ja_prospectados: 1,
  descadastrados: 1,
  ja_no_crm: 1,
  sem_chave: 1,
  motivo_desconhecido: 0,
});
assert.equal(
  apiFailureMessage({ error: 'supabase_error', details: { code: '23505', message: 'duplicate foo@bar.com https://example.com/path' } }, 502),
  'supabase_error: HTTP 502: DB 23505: duplicate [email] [url]',
);

const limited = applyNicheQuota([
  { nicho: 'Medicina e saúde', score: 90 },
  { nicho: 'Medicina e saúde', score: 80 },
  { nicho: 'Psicologia', score: 75 },
], 1);
assert.equal(limited.length, 2);
assert.deepEqual(limited.map((item) => item.nicho), ['Medicina e saúde', 'Psicologia']);

console.log('prospeccao runner tests passed');
