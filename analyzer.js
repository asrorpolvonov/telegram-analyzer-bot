const { GoogleGenerativeAI } = require("@google/generative-ai");
const fs = require('fs');
require('dotenv').config();

let genAI = null;
if (process.env.GEMINI_API_KEY) {
    genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
}

function safeJsonParse(content) {
    let raw = content;
    if (raw.startsWith("```json")) raw = raw.slice(7);
    if (raw.startsWith("```")) raw = raw.slice(3);
    if (raw.endsWith("```")) raw = raw.slice(0, -3);
    raw = raw.trim();
    try {
        return JSON.parse(raw);
    } catch (e) {
        console.error("JSON parse error:", e);
        return [];
    }
}

async function analyzeTextForTasks(text) {
    if (!genAI) return [];
    try {
        const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
        const prompt = `Analyze the following text from a Telegram message.
        Extract any actionable tasks, who they are assigned to (if mentioned), and the deadline (if mentioned).
        Return purely a JSON array of objects with keys: "task_text", "assignee", "deadline".
        If there are no tasks, return an empty array [].
        Do not return markdown formatting (like \`\`\`json), just the raw JSON string.
        Text to analyze:
        ${text}`;
        
        const result = await model.generateContent(prompt);
        return safeJsonParse(result.response.text());
    } catch (error) {
        console.error("Error analyzing text with Gemini:", error);
        return [];
    }
}

async function analyzeHistoryJSON(filePath) {
    if (!genAI) return [];
    try {
        const fileContent = fs.readFileSync(filePath, 'utf-8');
        const data = JSON.parse(fileContent);
        
        let allMessages = "";
        
        // Single chat export format vs Full account export format
        let msgsArray = [];
        if (data.messages) {
            msgsArray = data.messages;
        } else if (data && data.chats && data.chats.list) {
            data.chats.list.forEach(chat => {
                if (chat.messages) msgsArray = msgsArray.concat(chat.messages);
            });
        }
        
        msgsArray.forEach(msg => {
            if (msg.type === "message" && msg.text) {
                let text = "";
                if (typeof msg.text === "string") text = msg.text;
                else if (Array.isArray(msg.text)) {
                    text = msg.text.map(t => typeof t === "string" ? t : (t.text || "")).join("");
                }
                const from = msg.from || "A'zo";
                if (text.length > 5) {
                    allMessages += `${from}: ${text}\n`;
                }
            }
        });
        
        if (allMessages.length === 0) return [];

        const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
        const prompt = `Analyze the following Telegram chat history. Extract any actionable tasks, who they are assigned to (if mentioned), and the deadline (if mentioned).
        Return purely a JSON array of objects with keys: "task_text", "assignee", "deadline".
        If there are no tasks, return an empty array [].
        Do not return markdown formatting, just the raw JSON string.
        Chat History:
        ${allMessages.substring(0, 900000)}`; 
        
        const result = await model.generateContent(prompt);
        return safeJsonParse(result.response.text());
    } catch (e) {
        console.error("Error analyzing JSON history:", e);
        return [];
    }
}

module.exports = { analyzeTextForTasks, analyzeHistoryJSON };
