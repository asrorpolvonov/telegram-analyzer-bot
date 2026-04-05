const { Telegraf, Markup } = require('telegraf');
const cron = require('node-cron');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
require('dotenv').config();
const { initDb, recordActiveChat, getActiveChats, addTask, getTasks, completeTask, deleteCompletedTasks } = require('./database');
const { analyzeTextForTasks, analyzeHistoryJSON } = require('./analyzer');

if (!process.env.BOT_TOKEN) {
    console.error("BOT_TOKEN is not set!");
    process.exit(1);
}

const bot = new Telegraf(process.env.BOT_TOKEN);

bot.start((ctx) => {
    if (ctx.chat.type === 'private') {
        recordActiveChat(ctx.chat.id); // Broadcast faqat shaxsiy (private) chatlarga yuboriladi
        ctx.reply("Assalomu alaykum! Men vazifalarni aniqlovchi aqlli botman.\n" +
                  "Meni guruhingizga qo'shib qo'ysangiz, men u yerda MUTLAQO JIM turaman, xalaqit bermayman. " +
                  "Faqatgina guruhdagi vazifalarni quloq qilib bazaga yozib boraman.\n\n" +
                  "Natijalarni, ya'ni kim qanday vazifa qilishi kerakligini, /tasks buyrug'i orqali FAQA shu yerda (botning ichidan) ko'rishingiz mumkin.");
    }
});

bot.command('tasks', async (ctx) => {
    if (ctx.chat.type === 'private') {
        recordActiveChat(ctx.chat.id);
        await sendTasksForChat(ctx, true);
    }
});

// Har kuni ertalab 08:00 da bot faqat shaxsiy (private) chatga jadval jo'natadi
cron.schedule('0 8 * * *', async () => {
    try {
        await deleteCompletedTasks(); 
        const activeChats = await getActiveChats();
        for (const chatId of activeChats) {
            try {
                const tasks = await getTasks(null, "pending"); // Barcha chatlardagi vazifalarni oladi
                if (tasks && tasks.length > 0) {
                    await bot.telegram.sendMessage(chatId, "🌅 <b>Xayrli tong! Bugungi kutilayotgan vazifalar holati:</b>", { parse_mode: 'HTML' });
                    await sendTasksForChat({ telegram: bot.telegram, reply: (text, extra) => bot.telegram.sendMessage(chatId, text, extra) }, true);
                }
            } catch (e) {
                console.error(`Xabar yuborib bo'lmadi error: ${chatId}`, e);
            }
        }
    } catch (e) {
        console.error(e);
    }
});

async function sendTasksForChat(ctxOrBot) {
    try {
        // null - barcha kelgan vazifalarni chatidan qat'iy nazar o'qish uchun
        const tasks = await getTasks(null, "pending");
        
        let replyFn = ctxOrBot.reply.bind(ctxOrBot);

        if (!tasks || tasks.length === 0) {
            return replyFn("Hozircha hech qanday yangi vazifa topilmadi.");
        }
        
        for (let idx = 0; idx < tasks.length; idx++) {
            const t = tasks[idx];
            const assignee = t.assignee || "Biriktirilmagan";
            const deadline = t.deadline || "Muddati yo'q";
            const msg = `📌 <b>Vazifa:</b> ${t.text}\n👤 <b>Mas'ul:</b> <i>${assignee}</i>\n⏰ <b>Muddat:</b> <i>${deadline}</i>`;
            
            await replyFn(msg, { 
                parse_mode: 'HTML',
                ...Markup.inlineKeyboard([
                    Markup.button.callback('Bajarildi ✅', `done_${t.id}`)
                ])
            });
        }
    } catch (e) {
        console.error(e);
    }
}

bot.action(/done_(\d+)/, async (ctx) => {
    const taskId = ctx.match[1];
    try {
        await completeTask(taskId);
        await ctx.answerCbQuery("Vazifa bajarildi deb belgilandi!");
        await ctx.editMessageText(ctx.callbackQuery.message.text + "\n\n✅ <b>BAJARILDI!</b>", { parse_mode: 'HTML' });
    } catch (e) {
        console.error(e);
        await ctx.answerCbQuery("Xatolik yuz berdi.");
    }
});

bot.on('text', async (ctx) => {
    const text = ctx.message.text;
    if (text.length < 10 || text.startsWith('/')) return;
    
    // API ni ortiqcha chaqirmaslik uchun yengil tezkor filtratsiya
    const lower = text.toLowerCase();
    const keywords = ["kerak", "qiling", "qilamiz", "vazifa", "topsiriq", "hozir", "tez", "ertagacha", "bugun", "shuni"];
    if (!keywords.some(kw => lower.includes(kw))) {
        return; 
    }
    
    try {
        const extractedTasks = await analyzeTextForTasks(text);
        if (extractedTasks && extractedTasks.length > 0) {
            for (const task of extractedTasks) {
                const taskText = task.task_text || "";
                const assignee = task.assignee || "Biriktirilmagan";
                const deadline = task.deadline || "Muddati yo'q";
                
                await addTask(ctx.chat.id, ctx.message.message_id, taskText, assignee, deadline);
                
                if (ctx.chat.type === 'private') {
                    const msg = `✅ <b>Yangi vazifa aniqlandi:</b>\n\n📌 <b>Vazifa:</b> ${taskText}\n👤 <b>Mas'ul:</b> <i>${assignee}</i>\n⏰ <b>Muddat:</b> <i>${deadline}</i>`;
                    await ctx.reply(msg, { parse_mode: 'HTML' });
                }
            }
        }
    } catch (e) {
        console.error(e);
    }
});

bot.on('document', async (ctx) => {
    if (ctx.chat.type !== 'private') return; // Faqat shaxsiyda qabul qiladi
    
    const fileName = ctx.message.document.file_name;
    if (!fileName.endsWith('.json')) {
        return ctx.reply("Iltimos, Telegramdan ko'chirib olingan .json formatidagi tarix faylini yuboring.");
    }
    
    ctx.reply("Fayl qabul qilindi. Tarix tahlil qilinmoqda, kuting...");
    
    try {
        const fileId = ctx.message.document.file_id;
        const fileUrl = await ctx.telegram.getFileLink(fileId);
        const response = await axios.get(fileUrl.href, { responseType: 'arraybuffer' });
        
        const tempPath = path.join(__dirname, 'temp_history.json');
        fs.writeFileSync(tempPath, response.data);
        
        const extractedTasks = await analyzeHistoryJSON(tempPath);
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        
        if (extractedTasks && extractedTasks.length > 0) {
            let replyText = "✅ <b>Tarixdan quyidagi vazifalar topildi va jadvaliga tushirildi:</b>\n\n";
            let idx = 1;
            for (const task of extractedTasks) {
                const taskText = task.task_text || "";
                const assignee = task.assignee || "Biriktirilmagan";
                const deadline = task.deadline || "Muddati yo'q";
                
                await addTask(ctx.chat.id, ctx.message.message_id, taskText, assignee, deadline);
                
                replyText += `<b>${idx}.</b> ${taskText}\n👤 Mas'ul: <i>${assignee}</i>\n⏰ Muddat: <i>${deadline}</i>\n\n`;
                idx++;
            }
            await ctx.reply(replyText, { parse_mode: 'HTML' });
        } else {
            await ctx.reply("Fayldan hech qanday aniq vazifa topilmadi.");
        }
    } catch (e) {
        console.error(e);
        await ctx.reply("Xatolik yuz berdi. Fayl hajmi bot ruxsat berganidan katta (20mb) bo'lishi mumkin yoki format xato.");
    }
});

initDb().then(() => {
    console.log("Database initialized");
    bot.launch();
    console.log("Bot started!");
    
    // Render.com bepul serverida ishlab turishi uchun port ochamiz
    const http = require('http');
    http.createServer((req, res) => {
        res.writeHead(200, {'Content-Type': 'text/plain'});
        res.end("Bot is running!");
    }).listen(process.env.PORT || 3000, () => {
        console.log("Dummy server is active on port " + (process.env.PORT || 3000));
    });

}).catch(console.error);

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
