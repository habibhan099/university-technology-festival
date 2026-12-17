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

app.use(cors({ origin: runtimeConfig.corsOrigin }));
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/festival", festivalRoutes);
app.use("/api/users", userRoutes);

app.get("/", (req, res) => {
    res.json({
        message: "University Technology Festival API is running"
    });
});

const PORT = process.env.PORT || 5000;

initializeStore()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });
    })
    .catch((error) => {
        console.error('Failed to connect to MongoDB or initialize the server:', error.message);
        process.exitCode = 1;
    });