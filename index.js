
const express = require('express');
const dotenv = require('dotenv');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const { GoogleGenAI } = require('@google/genai');

dotenv.config();
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

const genAI = new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY });

// Default generation config (can be overridden per request)
const DEFAULT_GEN_CONFIG = {
    temperature: 0.2,
    topP: 0.95,
    topK: 40,
    maxOutputTokens: 512,
};

// Basic optional safety settings placeholder (customize as needed)
// Docs: pass array of { category, threshold }
const DEFAULT_SAFETY = undefined; // e.g. [{ category: 'HARM_CATEGORY_HATE', threshold: 'BLOCK_NONE' }]

// Helper to merge & sanitize numeric overrides
function buildGenerationConfig(body) {
    const cfg = { ...DEFAULT_GEN_CONFIG };
    ['temperature', 'topP', 'topK', 'maxOutputTokens'].forEach(k => {
        if (body[k] !== undefined) {
            const n = Number(body[k]);
            if (!Number.isNaN(n)) cfg[k] = n;
        }
    });
    if (Array.isArray(body.stopSequences)) {
        cfg.stopSequences = body.stopSequences.slice(0, 8);
    } else if (typeof body.stopSequences === 'string') {
        cfg.stopSequences = body.stopSequences.split(',').map(s => s.trim()).filter(Boolean).slice(0, 8);
    }
    if (typeof body.responseMimeType === 'string') cfg.responseMimeType = body.responseMimeType;
    return cfg;
}

function extractText(response) {
    return response?.candidates?.[0]?.content?.parts?.map(p => p?.text || '').join('') || '';
}

async function generate(contents, generationConfig, safetySettings) {
    return genAI.models.generateContent({
        model: 'models/gemini-2.0-flash',
        contents,
        generationConfig,
        safetySettings,
    });
}

// Parse `context` sent from frontend. `context` may be a JSON string (from multipart
// forms) or an actual array (from application/json). Normalize to an array of
// { role, content } objects. Then convert to Gemini "contents" shape where each
// content item is { role, parts: [{ text: ... }] }.
function buildContentsFromContext(maybeContext) {
    if (!maybeContext) return [];
    let ctx = maybeContext;
    if (typeof ctx === 'string') {
        try { ctx = JSON.parse(ctx); } catch (e) { ctx = null; }
    }
    if (!Array.isArray(ctx)) return [];
    const contents = [];
    for (const item of ctx) {
        if (!item || typeof item.content !== 'string') continue;
        // Map frontend role 'bot' to Gemini 'assistant'
        const role = (item.role === 'bot') ? 'assistant' : item.role || 'user';
        contents.push({ role, parts: [{ text: item.content }] });
    }
    return contents;
}

const upload = multer({ dest: 'uploads/'})

// Text generation (JSON)
// Accept both JSON and multipart/form-data (fields only)
app.post('/generate-text', require('multer')().none(), async (req, res) => {
    const prompt = (req.body?.prompt || '').toString().trim();
    if (!prompt) return res.status(400).json({ error: 'prompt is required' });
    try {
        const generationConfig = buildGenerationConfig(req.body);
    // Respect conversation context from client (if provided)
    const prior = buildContentsFromContext(req.body.context);
    const contents = prior.concat([{ role: 'user', parts: [{ text: prompt }] }]);
        const response = await generate(contents, generationConfig, DEFAULT_SAFETY);
        const text = extractText(response);
        res.json({ text, usage: response?.usageMetadata, generationConfig });
    } catch (error) {
        res.status(500).json({ error: error?.response?.data?.error?.message || error.message || 'Generation failed' });
    }
});

// Convert image file to a format suitable for Gemini
const imageToGenerativePart = (filePath, mimeType = 'image/png') => ({
    inlineData: {
        data: fs.readFileSync(filePath).toString('base64'),
        mimeType,
    },
});

// Image understanding (returns text about the image)
app.post('/generate-image', upload.single('image'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'image file (field name: image) is required' });
    const prompt = (req.body?.prompt || 'Describe this image').toString().trim();
    const image = imageToGenerativePart(req.file.path, req.file.mimetype || 'image/png');
    try {
        const generationConfig = buildGenerationConfig(req.body);
        const prior = buildContentsFromContext(req.body.context);
        const contents = prior.concat([{ role: 'user', parts: [{ text: prompt }, image] }]);
        const response = await generate(contents, generationConfig, DEFAULT_SAFETY);
        const text = extractText(response);
        res.json({ text, usage: response?.usageMetadata, generationConfig });
    } catch (error) {
        res.status(500).json({ error: error?.response?.data?.error?.message || error.message || 'Image understanding failed' });
    } finally {
        if (req.file?.path) fs.unlink(req.file.path, () => {});
    }
});

// Audio analysis (basic) – returns text about uploaded audio
app.post('/generate-audio', upload.single('audio'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'audio file (field name: audio) is required' });
    const prompt = (req.body?.prompt || 'Transcribe or analyze the following audio:').toString();
    const audioBuffer = fs.readFileSync(req.file.path);
    const audioPart = { inlineData: { data: audioBuffer.toString('base64'), mimeType: req.file.mimetype } };
    try {
        const generationConfig = buildGenerationConfig(req.body);
    const prior = buildContentsFromContext(req.body.context);
    const contents = prior.concat([{ role: 'user', parts: [{ text: prompt }, audioPart] }]);
    const response = await generate(contents, generationConfig, DEFAULT_SAFETY);
        const text = extractText(response);
        res.json({ text, usage: response?.usageMetadata, generationConfig });
    } catch (error) {
        res.status(500).json({ error: error?.response?.data?.error?.message || error.message || 'Audio analysis failed' });
    } finally {
        if (req.file?.path) fs.unlink(req.file.path, () => {});
    }
});

// Document analysis
app.post('/generate-document', upload.single('document'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'document file (field name: document) is required' });
    const prompt = (req.body?.prompt || 'Analyse this document:').toString();
    const buffer = fs.readFileSync(req.file.path);
    const documentPart = { inlineData: { data: buffer.toString('base64'), mimeType: req.file.mimetype } };
    try {
        const generationConfig = buildGenerationConfig(req.body);
    const prior = buildContentsFromContext(req.body.context);
    const contents = prior.concat([{ role: 'user', parts: [{ text: prompt }, documentPart] }]);
    const response = await generate(contents, generationConfig, DEFAULT_SAFETY);
        const text = extractText(response);
        res.json({ text, usage: response?.usageMetadata, generationConfig });
    } catch (error) {
        res.status(500).json({ error: error?.response?.data?.error?.message || error.message || 'Document analysis failed' });
    } finally {
        if (req.file?.path) fs.unlink(req.file.path, () => {});
    }
});


const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Gemini app is running on port: ${PORT}`)
})
