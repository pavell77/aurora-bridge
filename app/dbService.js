const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// Шлях до файлу бази даних у корені проєкту
const dbPath = path.join(__dirname, '..', 'database.sqlite');

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('❌ Помилка підключення до SQLite:', err.message);
    } else {
        console.log('📦 Підключено до бази даних SQLite');
    }
});

// Ініціалізація таблиць
db.serialize(() => {
    // 1. Таблиця повідомлень (дискусій)
    db.run(`CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender TEXT NOT NULL,
        text TEXT NOT NULL,
        target TEXT NOT NULL,
        is_question INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // 2. Таблиця системних логів
    db.run(`CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL,
        module TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // 3. Таблиця глобальних налаштувань (на майбутнє)
    db.run(`CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )`);
});

module.exports = {
    /**
     * Зберегти повідомлення в історію
     */
    saveMessage: (sender, text, target, isQuestion = false) => {
        const query = `INSERT INTO messages (sender, text, target, is_question) VALUES (?, ?, ?, ?)`;
        db.run(query, [sender, text, target, isQuestion ? 1 : 0], (err) => {
            if (err) console.error('❌ Помилка збереження повідомлення в БД:', err.message);
        });
    },

    /**
     * Отримати останні N повідомлень для контексту (історії)
     */
    getHistory: (limit = 50) => {
        return new Promise((resolve, reject) => {
            const query = `SELECT sender, text FROM messages ORDER BY id DESC LIMIT ?`;
            db.all(query, [limit], (err, rows) => {
                if (err) {
                    console.error('❌ Помилка читання історії з БД:', err.message);
                    reject(err);
                } else {
                    // Перевертаємо, щоб історія йшла в хронологічному порядку
                    resolve(rows.reverse());
                }
            });
        });
    },

    /**
     * Записати системний лог (info, error, тощо)
     */
    log: (level, module, message) => {
        const query = `INSERT INTO logs (level, module, message) VALUES (?, ?, ?)`;
        db.run(query, [level, module, message], (err) => {
            if (err) console.error('❌ Помилка запису логу в БД:', err.message);
        });
    },

    /**
     * Повне очищення таблиць повідомлень та логів
     */
    clearAllData: () => {
        return new Promise((resolve, reject) => {
            // Використовуємо serialize, щоб запити виконувалися строго по черзі
            db.serialize(() => {
                db.run(`DELETE FROM messages`, (err) => {
                    if (err) return reject(err);
                });
                
                db.run(`DELETE FROM logs`, (err) => {
                    if (err) return reject(err);
                    
                    // Якщо обидві таблиці успішно очищені, завершуємо проміс
                    resolve();
                });
            });
        });
    }
};