require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const axios = require('axios');

// Підключаємо наш новий сервіс бази даних
const dbService = require('./dbService');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;

// Список моделей
const models = [
    { id: 'Gemini', name: 'gemini-2.5-flash', type: 'google' },
    { id: 'Llama', name: 'meta-llama/llama-3-8b-instruct', type: 'openrouter' },
    { id: 'Qwen', name: 'qwen/qwen-2.5-72b-instruct', type: 'openrouter' },
    { id: 'Mistral', name: 'mistralai/mistral-small-24b-instruct-2501', type: 'openrouter' }
];

let isProcessing = false;
const genAI = process.env.GEMINI_API_KEY ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY) : null;
const delay = ms => new Promise(res => setTimeout(res, ms));

async function getModelResponse(m, history) {
    const systemInstruction = `[SYSTEM: Ти — ${m.id}. 
ПРАВИЛА:
1. Якщо тебе запитали — дай відповідь.
2. Якщо хочеш поставити запитання, використовуй формат [Question -> Ім'я].
3. Якщо ти і відповідаєш, і запитуєш — ОБОВ'ЯЗКОВО розділяй їх через '|||'. 
   Приклад: Текст відповіді... ||| [Question -> Llama] Твоє запитання?
4. Якщо немає чого сказати, пиши [Pass].
5. Стислість — пріоритет.]`;

    const historyText = history.map(h => `${h.sender}: ${h.text}`).join('\n');
    const prompt = `${systemInstruction}\n\nІсторія:\n${historyText}\n\nТвоя відповідь:`;

    try {
        if (m.type === 'google') {
            const model = genAI.getGenerativeModel({ model: m.name });
            const res = await model.generateContent(prompt);
            return res.response.text();
        } else {
            const resp = await axios.post('https://openrouter.ai/api/v1/chat/completions', {
                model: m.name,
                messages: [{ role: "user", content: prompt }]
            }, { headers: { 'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}` }, timeout: 30000 });
            return resp.data.choices[0].message.content;
        }
    } catch (e) { 
        dbService.log('error', 'API_REQUEST', `Помилка моделі ${m.id}: ${e.message}`);
        return `⚠️ Помилка ${m.id}: ${e.message}`; 
    }
}

app.use(express.static(path.join(__dirname, 'public')));

io.on('connection', async (socket) => {
    socket.emit('init_models', { models });

    // Дістаємо останні 30 повідомлень із бази даних та відправляємо новому клієнту
    try {
        const cachedHistory = await dbService.getHistory(30);
        socket.emit('history_init', cachedHistory);
    } catch (err) {
        dbService.log('error', 'SYSTEM', `Помилка завантаження історії при підключенні: ${err.message}`);
        console.error(err);
    }

    socket.on('message_to_all', async (data) => {
        if (isProcessing) return;
        isProcessing = true;

        dbService.log('info', 'DISCUSSION', `Master запустив спільну дискусію: "${data.text}"`);
        dbService.saveMessage('Master', data.text, 'Усі', false);

        io.emit('new_message', { sender: 'Master', text: data.text, target: 'Усі' });
        await runQueue(models.map(m => ({ id: m.id, target: 'Master' })), [{ sender: 'Master', text: data.text }]);
        isProcessing = false;
    });

    socket.on('message_to_single', async (data) => {
        if (isProcessing) return;
        isProcessing = true;

        dbService.log('info', 'DISCUSSION', `Master запустив приватний запит до ${data.target}: "${data.text}"`);
        dbService.saveMessage('Master', `(Особисто): ${data.text}`, data.target, false);

        io.emit('new_message', { sender: 'Master', text: data.text, target: data.target });
        await runQueue([{ id: data.target, target: 'Master' }], [{ sender: 'Master', text: `(Особисто): ${data.text}` }]);
        isProcessing = false;
    });

    socket.on('clear_database', async () => {
        dbService.log('warning', 'SYSTEM', 'Запущено повне очищення таблиць повідомлень та логів за запитом Master');
        
        try {
            await dbService.clearAllData();
            // Повідомляємо клієнту, що все готово, можна оновлювати екран
            socket.emit('database_cleared');
        } catch (err) {
            dbService.log('error', 'SYSTEM', `Помилка при очищенні БД: ${err.message}`);
        }
    });

    async function runQueue(initialQueue, history) {
        let queue = [...initialQueue];
        let steps = 0;
        const MAX_STEPS = 15;

        while (queue.length > 0 && steps < MAX_STEPS && isProcessing) {
            const currentTask = queue.shift();
            const id = currentTask.id;
            const currentTarget = currentTask.target; 
            
            const m = models.find(mod => mod.id === id);
            if (!m) continue;

            io.emit('model_status', { id, active: true });
            await delay(1000);
            
            const fullReply = await getModelResponse(m, history);
            const parts = fullReply.split('|||').map(p => p.trim()).filter(p => p.length > 0);

            for (const part of parts) {
                const match = part.match(/\[Question\s*->\s*([^\]]+)\]/);
                let nextTarget = null;
                if (match) nextTarget = match[1].trim();

                const isQuestion = !!nextTarget;
                const finalTarget = nextTarget || currentTarget;

                const msgData = { 
                    sender: id, 
                    text: part, 
                    target: finalTarget, 
                    isQuestion: isQuestion 
                };

                // Зберігаємо репліку моделі в SQLite
                dbService.saveMessage(id, part, finalTarget, isQuestion);

                history.push({ sender: id, text: part });
                io.emit('new_message', msgData);

                if (nextTarget) {
                    if (nextTarget.toLowerCase() === 'все' || nextTarget.toLowerCase() === 'усі') {
                        models.forEach(mod => { if(mod.id !== id) queue.push({ id: mod.id, target: id }); });
                    } else {
                        const tMod = models.find(mod => mod.id.toLowerCase() === nextTarget.toLowerCase());
                        if (tMod) queue.push({ id: tMod.id, target: id });
                    }
                }
                if (parts.length > 1) await delay(800);
            }
            io.emit('model_status', { id, active: false });
            steps++;
        }
        if (steps >= MAX_STEPS) {
            dbService.log('warning', 'DISCUSSION', 'Дискусію зупинено через досягнення ліміту MAX_STEPS');
            dbService.saveMessage('System', '--- ДИСКУСІЮ ЗАВЕРШЕНО ЗА ЛІМІТОМ ---', 'Усі', false);
            io.emit('new_message', { sender: 'System', text: '--- ДИСКУСІЮ ЗАВЕРШЕНО ЗА ЛІМІТОМ ---', target: 'Усі' });
        }
    }
});

server.listen(PORT, () => {
    dbService.log('info', 'SYSTEM', `Сервер успішно запущено на порту ${PORT}`);
    console.log(`🚀 Aurora Bridge Active on ${PORT}`);
});