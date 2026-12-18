const express = require("express");
const cors = require("cors");
require("dotenv").config();
const authRoutes = require("./routes/authRoutes");
const eventRoutes = require("./routes/eventRoutes");
const festivalRoutes = require("./routes/festivalRoutes");
const userRoutes = require("./routes/userRoutes");
const { initializeStore } = require("./models/store");
const { getRuntimeConfig } = require("./utils/runtimeConfig");

const app = express();
const runtimeConfig = getRuntimeConfig();
let storeInitialization;

app.use(cors({ origin: runtimeConfig.corsOrigin }));
app.use(express.json());

app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

function ensureStoreInitialized() {
    if (!storeInitialization) {
        storeInitialization = initializeStore().catch((error) => {
            storeInitialization = undefined;
            console.error('Failed to connect to MongoDB or initialize the server:', error.message);
            throw error;
        });
    }

    return storeInitialization;
}

app.use(async (req, res, next) => {
    try {
        await ensureStoreInitialized();
        next();
    } catch (error) {
        next(error);
    }
});

app.use("/api/auth", authRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/festival", festivalRoutes);
app.use("/api/users", userRoutes);

app.get("/", (req, res) => {
    res.json({
        message: "University Technology Festival API is running"
    });
});

app.use((error, req, res, next) => {
    console.error("Unhandled API error:", error);
    res.status(500).json({
        error: "Internal server error",
        detail: error && error.message ? error.message : "Unknown server error",
    });
});

const PORT = process.env.PORT || 5000;

if (require.main === module) {
    ensureStoreInitialized()
        .then(() => {
            app.listen(PORT, () => {
                console.log(`Server running on port ${PORT}`);
            });
        })
        .catch(() => {
            process.exitCode = 1;
        });
}

module.exports = app;
