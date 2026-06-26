const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { connectDB } = require('./database');
require('dotenv').config();


const app = express();

const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:3001',    process.env.CLIENT_URL
].filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true
}));
app.use(express.json());

const server = http.createServer(app);
const io = socketIo(server, {
    cors: { origin: allowedOrigins, credentials: true } // ✅ fixed
});

let usersCollection, messagesCollection;
let messagesCache = [];
const onlineUsers = new Map();

// ✅ MongoDB with auto-retry
async function startDB() {
    try {
        const db = await connectDB();
        usersCollection = db.collection('users');
        messagesCollection = db.collection('messages');
        const old = await messagesCollection.find().sort({ createdAt: -1 }).limit(50).toArray();
        messagesCache = old.reverse();
        console.log(`✅ MongoDB connected. Loaded ${messagesCache.length} messages`);
    } catch (err) {
        console.error('❌ MongoDB failed:', err.message);
        console.log('🔄 Retrying in 5 seconds...');
        setTimeout(startDB, 5000);
    }
}
startDB();

// ✅ Health check with DB status
app.get('/', (req, res) => {
    res.json({
        status: 'running',
        message: 'QuickTalk backend is live! 🚀',
        db: usersCollection ? 'connected' : 'disconnected',
    });
});

// ✅ SIGNUP with try/catch + null check
app.post('/signup', async (req, res) => {
    try {
        if (!usersCollection)
            return res.status(503).json({ error: 'Database not connected, try again' });
        const { username, age, gender, password } = req.body;
        if (!username || !age || !gender || !password)
            return res.status(400).json({ error: 'All fields required' });
        const existing = await usersCollection.findOne({ username });
        if (existing) return res.status(400).json({ error: 'Username taken' });
        const hashed = await bcrypt.hash(password, 10);
        await usersCollection.insertOne({ username, age, gender, password: hashed, createdAt: new Date() });
        res.json({ success: true });
    } catch (err) {
        console.error('Signup error:', err.message);
        res.status(500).json({ error: 'Server error, try again' });
    }
});

// ✅ LOGIN with try/catch + null check
app.post('/login', async (req, res) => {
    try {
        if (!usersCollection)
            return res.status(503).json({ error: 'Database not connected, try again' });
        const { username, password } = req.body;
        if (!username || !password)
            return res.status(400).json({ error: 'Username and password required' });
        const user = await usersCollection.findOne({ username });
        if (!user) return res.status(400).json({ error: 'Invalid credentials' });
        const match = await bcrypt.compare(password, user.password);
        if (!match) return res.status(400).json({ error: 'Invalid credentials' });
        const token = jwt.sign(
            { userId: user._id, username: user.username },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );
        res.json({ success: true, token, username: user.username });
    } catch (err) {
        console.error('Login error:', err.message);
        res.status(500).json({ error: 'Server error, try again' });
    }
});

// Socket.IO auth
io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) return next(new Error('No token'));
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        socket.userId = decoded.userId;
        socket.username = decoded.username;
        next();
    } catch (err) { next(new Error('Invalid token')); }
});

io.on('connection', (socket) => {
    console.log(`${socket.username} connected`);
    onlineUsers.set(socket.id, { userId: socket.userId, username: socket.username });
    socket.emit('previousMessages', messagesCache);
    socket.broadcast.emit('userJoined', { username: socket.username });
    broadcastUsers();

    socket.on('chatMessage', async (text) => {
        try {
            const msg = {
                id: Date.now(),
                username: socket.username,
                text,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                createdAt: new Date()
            };
            messagesCache.push(msg);
            if (messagesCache.length > 50) messagesCache.shift();
            if (messagesCollection) await messagesCollection.insertOne(msg);
            io.emit('newMessage', msg);
        } catch (err) {
            console.error('chatMessage error:', err.message);
        }
    });

    socket.on('typing', (isTyping) => {
        socket.broadcast.emit('userTyping', { username: socket.username, isTyping });
    });

    socket.on('changeUsername', async (newName, callback) => {
        try {
            const old = socket.username;
            if (old === newName) return callback({ success: false, message: 'Same name' });
            const existing = await usersCollection.findOne({ username: newName });
            if (existing) return callback({ success: false, message: 'Username taken' });
            await usersCollection.updateOne({ username: old }, { $set: { username: newName } });
            socket.username = newName;
            for (let [id, user] of onlineUsers.entries()) {
                if (user.userId === socket.userId) onlineUsers.set(id, { ...user, username: newName });
            }
            io.emit('usernameChangedSystem', { oldUsername: old, newUsername: newName });
            broadcastUsers();
            callback({ success: true, username: newName });
        } catch (err) {
            console.error('changeUsername error:', err.message);
            callback({ success: false, message: 'Server error' });
        }
    });

    socket.on('disconnect', () => {
        onlineUsers.delete(socket.id);
        io.emit('userLeft', { username: socket.username });
        broadcastUsers();
    });
});

function broadcastUsers() {
    const list = Array.from(onlineUsers.values()).map(u => ({ username: u.username }));
    io.emit('onlineUsers', list);
}

// ✅ Prevent crash
process.on('unhandledRejection', (err) => console.error('Unhandled Rejection:', err.message));
process.on('uncaughtException', (err) => console.error('Uncaught Exception:', err.message));

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`🚀 Backend on port ${PORT}`));