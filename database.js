const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, 'tasks.db');
const db = new sqlite3.Database(dbPath);

function initDb() {
    return new Promise((resolve, reject) => {
        db.run(`
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                chat_id INTEGER,
                message_id INTEGER,
                text TEXT,
                assignee TEXT,
                deadline TEXT,
                status TEXT DEFAULT 'pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `, (err) => {
            if (err) return reject(err);
            db.run(`
                CREATE TABLE IF NOT EXISTS active_chats (
                    chat_id INTEGER PRIMARY KEY
                )
            `, (err) => err ? reject(err) : resolve());
        });
    });
}

function recordActiveChat(chatId) {
    db.run("INSERT OR IGNORE INTO active_chats (chat_id) VALUES (?)", [chatId]);
}

function getActiveChats() {
    return new Promise((resolve, reject) => {
        db.all("SELECT chat_id FROM active_chats", (err, rows) => {
            if (err) reject(err);
            else resolve(rows.map(r => r.chat_id));
        });
    });
}

function addTask(chatId, messageId, text, assignee = null, deadline = null) {
    return new Promise((resolve, reject) => {
        db.run(`
            INSERT INTO tasks (chat_id, message_id, text, assignee, deadline)
            VALUES (?, ?, ?, ?, ?)
        `, [chatId, messageId, text, assignee, deadline], function(err) {
            if (err) reject(err);
            else resolve(this.lastID);
        });
    });
}

function getTasks(chatId = null, status = 'pending') {
    return new Promise((resolve, reject) => {
        let query = "SELECT * FROM tasks WHERE status = ?";
        let params = [status];
        if (chatId !== null) {
            query += " AND chat_id = ?";
            params.push(chatId);
        }
        
        db.all(query, params, (err, rows) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });
}

function completeTask(taskId) {
    return new Promise((resolve, reject) => {
        db.run("UPDATE tasks SET status = 'completed' WHERE id = ?", [taskId], (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

function deleteCompletedTasks() {
    return new Promise((resolve, reject) => {
        db.run("DELETE FROM tasks WHERE status = 'completed'", (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

module.exports = { initDb, recordActiveChat, getActiveChats, addTask, getTasks, completeTask, deleteCompletedTasks };
