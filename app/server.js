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

// === Gemini ===
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const geminiModel = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

// === Grok — более доступная модель ===
async function callGrok(message) {
    try {
        const response = await fetch('https://api.x.ai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.GROK_API_KEY}`
            },
            body: JSON.stringify({
                model: "grok-4-1-fast-reasoning",   // ← более доступная модель
                messages: [{ role: "user", content: message }],
                temperature: 0.7,
                max_tokens: 700
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`HTTP ${response.status}: ${errorText}`);
        }

        const data = await response.json();
        return data.choices[0].message.content;
    } catch (err) {
        console.error("❌ Grok Error:", err.message);
        return "Grok: Извини, сейчас небольшая проблема с подключением. Давай продолжим с Gemini!";
    }
}

app.use(express.static(path.join(__dirname, 'public')));

io.on('connection', (socket) => {
    console.log('🟢 Client connected');

    socket.on('message_to_all', async (data) => {
        if (data.sender !== 'User') return;

        console.log(`📨 User: ${data.text}`);

        io.emit('new_message', { sender: 'User', text: data.text });

        // Gemini
        try {
            const result = await geminiModel.generateContent(data.text);
            io.emit('new_message', { sender: 'Gemini', text: result.response.text() });
        } catch (err) {
            io.emit('new_message', { sender: 'Gemini', text: `Gemini: ${err.message}` });
        }

        // Grok
        const grokReply = await callGrok(data.text);
        io.emit('new_message', { sender: 'Grok', text: grokReply });
    });

    socket.on('disconnect', () => console.log('🔴 Client disconnected'));
});

server.listen(PORT, () => {
    console.log(`🚀 Aurora Bridge is running on http://localhost:${PORT}`);
    console.log(`   Gemini: gemini-2.5-flash | Grok: grok-4-1-fast-reasoning`);
});