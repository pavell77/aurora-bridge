const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// Путь к файлу базы данных в корне проекта
const dbPath = path.join(__dirname, '..', 'database.sqlite');

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('❌ Ошибка подключения к SQLite:', err.message);
    } else {
        console.log('📦 Подключено к базе данных SQLite');
    }
});

// Инициализация таблиц
db.serialize(() => {
    // 1. Таблица сообщений (дискуссий)
    db.run(`CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender TEXT NOT NULL,
        text TEXT NOT NULL,
        target TEXT NOT NULL,
        is_question INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // 2. Таблица системных логов
    db.run(`CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL,
        module TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // 3. Таблица глобальных настроек (на будущее)
    db.run(`CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )`);
});

module.exports = {
    /**
     * Сохранить сообщение в историю
     */
    saveMessage: (sender, text, target, isQuestion = false) => {
        const query = `INSERT INTO messages (sender, text, target, is_question) VALUES (?, ?, ?, ?)`;
        db.run(query, [sender, text, target, isQuestion ? 1 : 0], (err) => {
            if (err) console.error('❌ Ошибка сохранения сообщения в БД:', err.message);
        });
    },

    /**
     * Получить последние N сообщений для контекста (истории)
     */
    getHistory: (limit = 50) => {
        return new Promise((resolve, reject) => {
            const query = `SELECT sender, text FROM messages ORDER BY id DESC LIMIT ?`;
            db.all(query, [limit], (err, rows) => {
                if (err) {
                    console.error('❌ Ошибка чтения истории из БД:', err.message);
                    reject(err);
                } else {
                    // Переворачиваем, чтобы история шла в хронологическом порядке
                    resolve(rows.reverse());
                }
            });
        });
    },

    /**
     * Записать системный лог (info, error, etc.)
     */
    log: (level, module, message) => {
        const query = `INSERT INTO logs (level, module, message) VALUES (?, ?, ?)`;
        db.run(query, [level, module, message], (err) => {
            if (err) console.error('❌ Ошибка записи лога в БД:', err.message);
        });
    },

    /**
     * Полная очистка таблиц сообщений и логов
     */
    clearAllData: () => {
        return new Promise((resolve, reject) => {
            // Используем serialize, чтобы запросы выполнялись строго по очереди
            db.serialize(() => {
                db.run(`DELETE FROM messages`, (err) => {
                    if (err) return reject(err);
                });
                
                db.run(`DELETE FROM logs`, (err) => {
                    if (err) return reject(err);
                    
                    // Если обе таблицы успешно очищены, завершаем промис
                    resolve();
                });
            });
        });
    }

    
};