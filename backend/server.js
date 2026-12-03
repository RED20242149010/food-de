
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const path = require("path");

require("dotenv").config();

const {
  authenticateToken,
  authorizeAdmin,
} = require("./middleware/authMiddleware");

const app = express();

// ==========================================
// GLOBAL MIDDLEWARE
// ==========================================

app.use(cors());

app.use(express.json());

// SSLCommerz sends some callbacks and IPN
// notifications as URL-encoded form data.
app.use(express.urlencoded({ extended: false }));

// ==========================================
// SERVER CONFIGURATION
// ==========================================

const PORT = process.env.PORT || 5000;

// ==========================================
// SERVE UPLOADED FOOD IMAGES
// ==========================================

app.use(
  "/uploads",
  express.static(path.join(__dirname, "uploads"))
);

// ==========================================
// ROOT ROUTE
// ==========================================

app.get("/", (req, res) => {
  res.send("4Cheez Backend Server is Running!");
});

// ==========================================
// MONGODB CONNECTION EVENTS
// ==========================================

mongoose.connection.on("connected", () => {
  console.log("MongoDB connected successfully!");
});

mongoose.connection.on("disconnected", () => {
  console.log("WARNING: MongoDB connection lost!");
});

mongoose.connection.on("reconnected", () => {
  console.log("MongoDB reconnected successfully!");
});

mongoose.connection.on("error", (error) => {
  console.error("MongoDB connection error:", error);
});

mongoose.connection.on("close", () => {
  console.log("MongoDB connection closed!");
});

// ==========================================
// REGISTER ALL API ROUTES
// ==========================================

function registerRoutes() {

  // ==========================================
  // CUSTOMER AUTHENTICATION
  // ==========================================

  const authRoutes = require("./routes/authRoutes");

  app.use("/api/auth", authRoutes);

  // ==========================================
  // CUSTOMER ORDER ROUTES
  // ==========================================

  const orderRoutes = require("./routes/orderRoutes");

  app.use("/api/orders", orderRoutes);

  // ==========================================
  // SSLCOMMERZ PAYMENT ROUTES
  // ==========================================

  const paymentRoutes = require("./routes/paymentRoutes");

  app.use("/api/payments", paymentRoutes);

  // ==========================================
  // CUSTOMER COUPON ROUTES
  // ==========================================

  const couponRoutes = require("./routes/couponRoutes");

  app.use("/api/coupons", couponRoutes);

  // ==========================================
  // GEMINI AI ROUTES
  // ==========================================

  const geminiRoutes = require("./routes/geminiRoutes");

  app.use("/api/ai", geminiRoutes);

  // ==========================================
  // ADMIN AUTHENTICATION
  // ALL /api/admin ROUTES REQUIRE ADMIN ACCESS
  // ==========================================

  app.use(
    "/api/admin",
    authenticateToken,
    authorizeAdmin
  );

  // ==========================================
  // ADMIN DASHBOARD, ORDERS, FOODS,
  // CUSTOMERS, COUPONS AND SETTINGS
  // ==========================================

  const adminRoutes = require("./routes/adminRoutes");

  app.use("/api/admin", adminRoutes);

  // ==========================================
  // ADMIN RECOMMENDATION ROUTES
  // ==========================================

  const recommendationRoutes = require(
    "./routes/recommendationRoutes"
  );

  app.use(
    "/api/admin/recommendations",
    recommendationRoutes
  );

  // ==========================================
  // ADMIN REVIEW ROUTES
  // ==========================================

  const reviewRoutes = require("./routes/reviewRoutes");

  app.use(
    "/api/admin/reviews",
    reviewRoutes
  );

  // ==========================================
  // CUSTOMER REVIEW ROUTES
  // ==========================================

  const customerReviewRoutes = require(
    "./routes/customerReviewRoutes"
  );

  app.use(
    "/api/reviews",
    customerReviewRoutes
  );

  // ==========================================
  // PUBLIC FOOD ROUTES
  // CUSTOMER MENU
  // ==========================================

  const foodRoutes = require("./routes/foodRoutes");

  app.use(
    "/api/foods",
    foodRoutes
  );

  console.log("All API routes registered successfully.");
}

// ==========================================
// START EXPRESS SERVER
// ==========================================

function startExpressServer() {

  app.listen(PORT, () => {

    console.log("");

    console.log("=================================");
    console.log("       4CHEEZ BACKEND STARTED");
    console.log("=================================");

    console.log(`Server: http://localhost:${PORT}`);

    console.log("---------------------------------");
    console.log("CUSTOMER APIs");
    console.log("---------------------------------");

    console.log(`Auth API: http://localhost:${PORT}/api/auth`);

    console.log(`Order API: http://localhost:${PORT}/api/orders`);

    console.log(`Coupon API: http://localhost:${PORT}/api/coupons`);

    console.log(`Food API: http://localhost:${PORT}/api/foods`);

    console.log(`Review API: http://localhost:${PORT}/api/reviews`);

    console.log("---------------------------------");
    console.log("PAYMENT APIs");
    console.log("---------------------------------");

    console.log(`Payment API: http://localhost:${PORT}/api/payments`);

    console.log(`Payment Create: http://localhost:${PORT}/api/payments/create`);

    console.log(`Payment IPN: http://localhost:${PORT}/api/payments/ipn`);

    console.log("---------------------------------");
    console.log("AI API");
    console.log("---------------------------------");

    console.log(`AI API: http://localhost:${PORT}/api/ai`);

    console.log("---------------------------------");
    console.log("ADMIN APIs");
    console.log("---------------------------------");

    console.log(`Admin API: http://localhost:${PORT}/api/admin`);

    console.log(
      `Admin Recommendations: http://localhost:${PORT}/api/admin/recommendations`
    );

    console.log(
      `Admin Reviews: http://localhost:${PORT}/api/admin/reviews`
    );

    console.log("---------------------------------");
    console.log("UPLOADS");
    console.log("---------------------------------");

    console.log(
      `Food Images: http://localhost:${PORT}/uploads/`
    );

    console.log("---------------------------------");
    console.log("PAYMENT CONFIGURATION");
    console.log("---------------------------------");

    console.log(
      `SSLCommerz Mode: ${
        process.env.SSLCOMMERZ_IS_SANDBOX === "false"
          ? "LIVE"
          : "SANDBOX"
      }`
    );

    console.log(
      `SSLCommerz Store ID: ${
        process.env.SSLCOMMERZ_STORE_ID
          ? "Configured"
          : "MISSING"
      }`
    );

    console.log(
      `SSLCommerz Store Password: ${
        process.env.SSLCOMMERZ_STORE_PASSWORD
          ? "Configured"
          : "MISSING"
      }`
    );

    console.log("=================================");
    console.log("4CHEEZ SERVER IS READY!");
    console.log("=================================");
    console.log("");
  });
}

// ==========================================
// CONNECT TO MONGODB AND START APPLICATION
// ==========================================

async function startServer() {

  try {

    console.log("");
    console.log("Connecting to MongoDB...");

    // Check MongoDB configuration.

    if (!process.env.MONGO_URI) {

      throw new Error(
        "MONGO_URI is missing from your backend .env file."
      );

    }

    // Connect to MongoDB.

    await mongoose.connect(process.env.MONGO_URI, {
      serverSelectionTimeoutMS: 15000,
      autoSelectFamily: false,
    });

    console.log("MongoDB connection established.");

    console.log(
      "MongoDB connection state:",
      mongoose.connection.readyState
    );

    // Verify MongoDB connection.

    const result = await mongoose.connection.db
      .admin()
      .ping();

    console.log("MongoDB ping successful!");
    console.log("Ping result:", result);

    // Register all API routes.

    registerRoutes();

    // Start Express server.

    startExpressServer();

  } catch (error) {

    console.error("");

    console.error("=================================");
    console.error("       BACKEND STARTUP ERROR");
    console.error("=================================");

    console.error(error);

    console.error("=================================");

    process.exit(1);

  }

}

// ==========================================
// START APPLICATION
// ==========================================

startServer();
