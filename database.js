
require('dotenv').config();
// MongoDB package se MongoClient import kar rahe hain
const { MongoClient } = require('mongodb');


// .env file se MongoDB connection URI le rahe hain
// Example:
// mongodb+srv://username:password@cluster.mongodb.net/
const uri = process.env.MONGODB_URI;


// MongoDB client create ho raha hai
const client = new MongoClient(uri, {

    // TLS enable
    // Connection encrypted aur secure hoga
    tls: true,

    // Invalid SSL certificates allow nahi karega
    // Security ke liye important
    tlsAllowInvalidCertificates: false,

    // MongoDB server find karne ke liye max wait time
    // 5000ms = 5 sec
    serverSelectionTimeoutMS: 5000,

    // Connection establish karne ke liye max wait time
    // 10000ms = 10 sec
    connectTimeoutMS: 10000,
});


// Database ka naam
const dbName = 'QuickTalkDB';


// Database variable
let db;


// Async function MongoDB connect karne ke liye parallerly
async function connectDB() {

    // MongoDB server se connect
    await client.connect();

    // Console success message
    console.log('✅ MongoDB Connected');

    // Specific database select
    db = client.db(dbName);

    // users collection me username field par unique index create
    // Is se duplicate usernames allow nahi honge
    await db.collection('users').createIndex(
        { username: 1 }, // 1 = ascending index
        { unique: true } // unique usernames
    );

    // Database object return
    return db;
}


// Database access function
function getDB() {

    // Current database object return karega
    return db;
}


// Functions export kar rahe hain
// Dusri files me use karne ke liye
module.exports = {
    connectDB,
    getDB
};