'use strict';

// The language model behind the assistant, as one small interface:
//     llm.generate({ system, prompt }) -> { text, model }
// `model` is the model that actually answered (it is written to the ledger).
// Swapping in another provider (for example a local Ollama model) means writing
// another object with the same generate() function.

// Model/API failures become errors with a status and a sentence a person can act on.
// (Never pass a 401 through: the browser would read it as "your session ended".)
function friendly(err) {
    const status = err && err.status;
    let message;
    if (status === 401 || status === 403 || /authentication|api key|apiKey/i.test(String(err && err.message))) {
        message = 'The AI assistant is not set up: the server has no valid Claude API key (ANTHROPIC_API_KEY).';
    } else if (status === 429 || status === 529) {
        message = 'The AI service is busy right now. Please try again in a minute.';
    } else {
        message = 'The AI service could not answer. Please try again.';
    }
    const e = new Error(message);
    e.status = 503;
    e.cause = err;
    console.error('[rag] model call failed:', err && err.message);
    return e;
}

function createClaudeLlm({
    model = process.env.CLAUDE_MODEL || 'claude-opus-5-5',
    effort = process.env.CLAUDE_EFFORT || 'medium',
    client = null
} = {}) {
    let sdkClient = client;
    function getClient() {
        if (!sdkClient) {
            const Anthropic = require('@anthropic-ai/sdk');
            // Credentials come from the environment: ANTHROPIC_API_KEY, or an
            // `ant auth login` profile on a developer machine.
            sdkClient = new (Anthropic.default || Anthropic)();
        }
        return sdkClient;
    }
    return {
        name: model,
        async generate({ system, prompt }) {
            let response;
            try {
                response = await getClient().beta.messages.create({
                    model,
                    max_tokens: 16000,
                    // If a safety classifier declines, the API retries on a fallback model
                    // inside the same call; the model that answered is in response.model.
                    betas: ['server-side-fallback-2026-07-01'],
                    fallbacks: 'default',
                    output_config: { effort },
                    system,
                    messages: [{ role: 'user', content: prompt }]
                });
            } catch (err) {
                throw friendly(err);
            }
            if (response.stop_reason === 'refusal') {
                const e = new Error('The assistant declined to answer this request.');
                e.status = 422;
                throw e;
            }
            const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
            if (!text) {
                const e = new Error('The assistant returned an empty answer. Please try again.');
                e.status = 502;
                throw e;
            }
            return { text, model: response.model || model };
        }
    };
}

module.exports = { createClaudeLlm };
