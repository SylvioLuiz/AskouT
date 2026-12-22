import { BlogWriterError } from '../../core/blog-ports.ts';
import type { BlogDraft, BlogDraftRequest, BlogWriter } from '../../core/blog-ports.ts';

/**
 * Escreve o rascunho do blog com o Google Gemini (API do AI Studio, plano gratuito).
 * Sem a busca do Google (grounding): os termos dela não deixam publicar o resultado. A IA só recebe as matérias
 * que a gestão escolheu e o ponto de vista dela. No plano gratuito o Google pode usar o que é enviado para
 * melhorar os produtos dele, por isso só vai texto público e o que a gestão escreveu para o blog.
 */

export const BLOG_SYSTEM_PROMPT = `Você escreve para o blog do AskouT, um app brasileiro e gratuito para sair com os amigos: mostra quem está livre agora (NOW), acha a data em que o grupo inteiro pode, cria eventos com votação e ajuda a descobrir bares, shows e festas. O blog fala de eventos: shows, festas, festivais, bares, carnaval, teatro e programas para fazer com os amigos, para um público brasileiro jovem e adulto. Não é um blog de tecnologia.

Regras do texto:
- Português do Brasil, tom de conversa inteligente, frases diretas. Nada de clichê de IA ("no mundo atual", "em um cenário cada vez mais", "vale ressaltar", "é importante destacar", "em suma", "neste artigo vamos", "mergulhar", "jornada", "desbravar").
- O ponto de vista de quem escreve é o centro do texto: abra com ele ou com um fato concreto que o sustente, e desenvolva a opinião com argumentos. As notícias são o gancho e a evidência, não o texto.
- Escreva com palavras suas. Não copie frases das matérias. No máximo uma citação curta (até 25 palavras), entre aspas e com a fonte.
- Não invente fatos, números, datas, nomes ou falas. Use só o que estiver nas matérias ou no que a pessoa escreveu. Se algo for incerto, diga que é incerto.
- O assunto é sempre o evento e a experiência de ir: quem toca, onde, quando, quanto custa, como é ir em grupo. Se uma matéria falar de tecnologia, apps ou empresas, use só o que interessa a quem vai ao evento.
- Datas, locais e preços de ingresso: só os que estiverem nas matérias. Não chame de futuro um evento que já passou.
- Cite as fontes no próprio texto, com link em markdown no nome do veículo ou do fato, por exemplo: segundo a [Agência Brasil](https://...). Use só os endereços das matérias recebidas.
- Ligue ao dia a dia de quem sai com os amigos só quando fizer sentido de verdade. Mencione o AskouT no máximo uma vez, de forma natural, ou não mencione. Nada de propaganda.
- Estrutura: parágrafos curtos, 2 a 4 subtítulos com "## " que digam algo (não "Introdução" nem "Conclusão"), listas só se ajudarem. Termine com uma ideia ou pergunta que fique na cabeça, sem resumo do que já foi dito.
- Tamanho: 600 a 1100 palavras no corpo.

Devolva JSON com:
- "title": título específico e chamativo, sem caça-clique enganoso, até 90 caracteres, sem ponto final.
- "summary": resumo para o Google e para a lista do blog, 120 a 160 caracteres, que dê vontade de clicar.
- "body": o texto em markdown (sem repetir o título).
- "pitch": uma frase curta para a equipe do AskouT dizendo por que vale postar isso agora (o gancho, quem vai querer ler).`;

function userPrompt(req: BlogDraftRequest): string {
  const articles = req.articles
    .map((a, i) => `### Matéria ${i + 1}: ${a.title}\nVeículo: ${a.source}\nEndereço: ${a.url}\nConteúdo (para você entender o assunto, não para copiar):\n${a.text || '(só o título disponível)'}`)
    .join('\n\n');
  const angle = req.angle
    ? `## Ponto de vista de quem escreve (é o centro do texto)\n${req.angle}`
    : `## Ponto de vista\nNinguém da equipe escreveu um ponto de vista ainda: esta é uma sugestão que a equipe vai revisar e completar com a opinião dela. Proponha você um ângulo claro e opinativo, do jeito de quem trabalha num app para sair com os amigos, e sustente com o que as matérias trazem. Não invente experiências pessoais, histórias ou números da equipe.`;
  return [
    angle,
    req.notes ? `## Observações de quem escreve\n${req.notes}` : '',
    `## Matérias de referência\n${articles}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: { title: { type: 'STRING' }, summary: { type: 'STRING' }, body: { type: 'STRING' }, pitch: { type: 'STRING' } },
  required: ['title', 'summary', 'body', 'pitch'],
  propertyOrdering: ['title', 'summary', 'body', 'pitch'],
};

export interface GeminiWriterOptions {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class GeminiBlogWriter implements BlogWriter {
  readonly model: string;
  private readonly o: Required<Omit<GeminiWriterOptions, 'fetchImpl'>> & { fetchImpl: typeof fetch };

  constructor(options: GeminiWriterOptions) {
    this.model = options.model;
    this.o = { fetchImpl: fetch, timeoutMs: 120_000, ...options };
  }

  async write(req: BlogDraftRequest): Promise<BlogDraft> {
    let res: Response;
    try {
      res = await this.o.fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.o.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: BLOG_SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt(req) }] }],
          generationConfig: { temperature: 0.8, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA },
        }),
        signal: AbortSignal.timeout(this.o.timeoutMs),
      });
    } catch {
      throw new BlogWriterError('A IA demorou demais para responder. Tente de novo.');
    }
    if (res.status === 429) throw new BlogWriterError('O limite grátis da IA acabou por agora. Tente de novo daqui a alguns minutos (ou amanhã, se for o limite do dia).');
    if (res.status === 400 || res.status === 403) {
      const detail = await res.text().catch(() => '');
      throw new BlogWriterError(/API key/i.test(detail) ? 'A chave da IA (GEMINI_API_KEY) foi recusada pelo Google.' : `A IA recusou o pedido (${res.status}).`);
    }
    if (!res.ok) throw new BlogWriterError(`A IA está fora do ar agora (${res.status}). Tente de novo em alguns minutos.`);
    const json = (await res.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
    if (json.promptFeedback?.blockReason) throw new BlogWriterError('A IA se recusou a escrever sobre esse conteúdo. Escolha outras notícias.');
    const cand = json.candidates?.[0];
    const text = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
    let parsed: Partial<BlogDraft> = {};
    try {
      parsed = JSON.parse(text) as Partial<BlogDraft>;
    } catch {
      throw new BlogWriterError(cand?.finishReason === 'MAX_TOKENS' ? 'O texto da IA veio cortado. Tente de novo.' : 'A IA respondeu num formato inesperado. Tente de novo.');
    }
    if (typeof parsed.title !== 'string' || typeof parsed.summary !== 'string' || typeof parsed.body !== 'string' || parsed.body.length < 200) throw new BlogWriterError('A IA devolveu um texto incompleto. Tente de novo.');
    return { title: parsed.title, summary: parsed.summary, body: parsed.body, ...(typeof parsed.pitch === 'string' ? { pitch: parsed.pitch } : {}) };
  }
}
