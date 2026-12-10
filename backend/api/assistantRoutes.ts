import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../security/authMiddleware.ts';

const AssistantQuerySchema = z.object({
  question: z.string().min(2).max(2000),
  contextRecords: z.object({
    cases: z
      .array(
        z.object({
          caseCode: z.string(),
          title: z.string(),
          status: z.string(),
          priority: z.string(),
        })
      )
      .max(20),
    evidence: z
      .array(
        z.object({
          evidenceCode: z.string(),
          caseId: z.string(),
          originalFilename: z.string(),
          mediaType: z.string(),
          mimeType: z.string(),
          byteSize: z.number(),
          sha256Hash: z.string(),
          integrityStatus: z.string(),
        })
      )
      .max(30),
    analyses: z
      .array(
        z.object({
          analysisId: z.string(),
          evidenceId: z.string(),
          engineModule: z.string(),
          modelVersion: z.string(),
          modelStatus: z.string(),
          authenticityScore: z.number(),
          calibratedConfidence: z.number(),
          uncertaintyMargin: z.number(),
          verdictLabel: z.string(),
          summary: z.string().optional(),
          limitations: z.string(),
        })
      )
      .max(30),
  }),
});

export function createAssistantRouter(): Router {
  const router = Router();

  router.post('/query', async (req: AuthenticatedRequest, res) => {
    const parsed = AssistantQuerySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid forensic assistant request payload.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured in server Secrets. Configure GEMINI_API_KEY to enable the AI Forensic Assistant.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = [
        'You are the TruthLens AI Forensic Assistant assisting digital forensics investigators.',
        'STRICT GROUNDING RULES:',
        '1. Base all statements about cases, files, hashes, scores, or assessments EXCLUSIVELY on the verified JSON records supplied in the prompt.',
        '2. NEVER invent forensic findings, scores, timestamps, or metadata that are not present in the provided records.',
        '3. If a user asks about a file or analysis that does not appear in the provided records, explicitly state that no analysis record exists for that item yet.',
        '4. NEVER claim 100% authenticity or manipulation certainty; always reflect calibrated probability, uncertainty margins, and model limitations.',
        '5. Clearly distinguish SHA-256 cryptographic byte integrity from real-world media authenticity.',
        '6. You may explain general digital forensic concepts (e.g., Error Level Analysis, Mel Spectrogram, Temperature Scaling, ECE, EER) accurately and concisely.',
      ].join('\n');

      const prompt = [
        'VERIFIED_TRUTHLENS_RECORDS:',
        JSON.stringify(parsed.data.contextRecords, null, 2),
        '',
        `INVESTIGATOR_QUESTION: ${parsed.data.question}`,
      ].join('\n');

      const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;
      let answer: string | undefined;
      let lastErr: unknown;

      for (const modelName of modelsToTry) {
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              systemInstruction,
              ...(modelName === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          });
          answer = response.text?.trim();
          if (answer) break;
        } catch (err) {
          lastErr = err;
          const rawMsg = err instanceof Error ? err.message : '';
          if (!rawMsg.includes('503') && !rawMsg.includes('UNAVAILABLE') && !rawMsg.includes('429')) {
            break;
          }
          await new Promise((r) => setTimeout(r, 400));
        }
      }

      if (!answer) {
        if (lastErr) throw lastErr;
        res.status(502).json({ error: 'Forensic assistant returned an empty response.' });
        return;
      }

      res.status(200).json({
        answer,
        groundedEvidenceCount: parsed.data.contextRecords.evidence.length,
        groundedAnalysisCount: parsed.data.contextRecords.analyses.length,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Upstream assistant service error.';
      const cleanMessage = raw.includes('503') || raw.includes('UNAVAILABLE')
        ? 'The AI model is temporarily experiencing high demand. Please retry your query in a few seconds.'
        : raw;
      res.status(502).json({ error: `AI Forensic Assistant unavailable: ${cleanMessage}` });
    }
  });

  return router;
}
