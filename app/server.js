require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;

// Конфиг моделей
const models = [
    { id: 'Gemini', name: 'gemini-2.5-flash', type: 'google' },
    //{ id: 'Grok', name: 'grok-2', type: 'openrouter' },
    //{ id: 'Llama', name: 'meta-llama/llama-3-8b-instruct', type: 'openrouter' },
    { id: 'Llama', name: 'meta-llama/llama-3-8b-instruct', type: 'openrouter' },
    { id: 'Qwen', name: 'qwen/qwen-2.5-72b-instruct', type: 'openrouter' },
    { id: 'Mistral', name: 'mistralai/mistral-small-24b-instruct-2501', type: 'openrouter' }
];

// Инициализация Gemini один раз
const genAI = process.env.GEMINI_API_KEY ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY) : null;

// Утилита для запросов к OpenRouter
const axios = require('axios'); // Добавь в начало файла

async function callOpenRouter(modelName, message) {
    try {
        const response = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
            model: modelName,
            messages: [{ role: "user", content: message }]
        }, {
            headers: {
                'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
                'Content-Type': 'application/json'
            }
        });

        return response.data.choices[0].message.content;
    } catch (e) {
        console.error(`❌ [${modelName}] Axios Error:`, e.response ? e.response.data : e.message);
        return `Ошибка ${modelName}: ${e.response ? e.response.status : 'Network Error'}`;
    }
}

app.use(express.static(path.join(__dirname, 'public')));

io.on('connection', (socket) => {
    console.log('🟢 Client connected');
    
    // ... внутри io.on('connection', ...) ...

socket.on('message_to_single', async (data) => {
    io.emit('new_message', { sender: 'User', text: `[To ${data.target}]: ${data.text}` });

        const targetModel = models.find(m => m.id === data.target);
        if (!targetModel) return;

        try {
            let reply = '';
            if (targetModel.type === 'google') {
                const model = genAI.getGenerativeModel({ model: targetModel.name });
                const res = await model.generateContent(data.text);
                reply = res.response.text();
            } else {
                reply = await callOpenRouter(targetModel.name, data.text);
            }
            io.emit('new_message', { sender: targetModel.id, text: reply });
        } catch (err) {
            io.emit('new_message', { sender: targetModel.id, text: `Ошибка: ${err.message}` });
        }
    });

    // Отправляем список моделей при подключении
    socket.emit('init_models', models);

    socket.on('message_to_all', async (data) => {
        io.emit('new_message', { sender: 'User', text: data.text });

        for (const m of models) {
            try {
                let reply = '';
                if (m.type === 'google') {
                    if (!genAI) throw new Error("GEMINI_API_KEY не задан");
                    const model = genAI.getGenerativeModel({ model: m.name });
                    const res = await model.generateContent(data.text);
                    reply = res.response.text();
                } else {
                    reply = await callOpenRouter(m.name, data.text);
                }
                io.emit('new_message', { sender: m.id, text: reply });
            } catch (err) {
                console.error(`❌ Ошибка модели ${m.id}:`, err.message);
                io.emit('new_message', { sender: m.id, text: `Ошибка: ${err.message}` });
            }
        }
    });
});

server.listen(PORT, () => {
    console.log(`🚀 Aurora Bridge running on http://localhost:${PORT}`);
});