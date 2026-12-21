const ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash'
]);

/**
 * Vercel Serverless Proxy for Google Gemini API.
 * Keeps GEMINI_API_KEY strictly server-side (never exposed in browser JS bundle).
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: { message: 'Method Not Allowed' } });
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({
      error: {
        code: 'SERVER_KEY_NOT_CONFIGURED',
        message: 'GEMINI_API_KEY is not configured on the server.'
      }
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: { message: 'Invalid JSON request body.' } });
    }
  }

  const requestedModel = typeof body?.model === 'string' ? body.model.trim() : 'gemini-3.5-flash-lite';
  const model = ALLOWED_MODELS.has(requestedModel) ? requestedModel : 'gemini-3.5-flash-lite';

  if (!Array.isArray(body?.contents) || body.contents.length === 0) {
    return res.status(400).json({ error: { message: 'Missing or empty contents array.' } });
  }

  const upstreamPayload = {
    contents: body.contents,
    generationConfig: {
      temperature: typeof body?.generationConfig?.temperature === 'number' ? body.generationConfig.temperature : 0.2,
      maxOutputTokens: Math.min(Number(body?.generationConfig?.maxOutputTokens) || 2048, 4096)
    }
  };

  if (body.systemInstruction) {
    upstreamPayload.systemInstruction = body.systemInstruction;
  }

  if (Array.isArray(body.tools) && body.tools.length > 0) {
    upstreamPayload.tools = body.tools;
  }

  try {
    const upstreamUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const upstreamRes = await fetch(upstreamUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(upstreamPayload)
    });

    const responseText = await upstreamRes.text();
    let parsed = null;
    try {
      parsed = JSON.parse(responseText);
    } catch {
      parsed = { error: { message: responseText || `HTTP ${upstreamRes.status}` } };
    }

    return res.status(upstreamRes.status).json(parsed);
  } catch (err) {
    console.error('[api/ai] Upstream Gemini error:', err?.message || err);
    return res.status(502).json({
      error: { message: 'Failed to reach upstream AI provider.' }
    });
  }
}
