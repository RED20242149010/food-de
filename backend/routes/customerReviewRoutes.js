
const express = require("express");
const mongoose = require("mongoose");

const Order = require("../models/Order");
const Review = require("../models/Review");

const {
  authenticateToken,
} = require("../middleware/authMiddleware");

const router = express.Router();

// ======================================================
// GET /api/reviews/food/:productId
// GET APPROVED REVIEWS FOR A FOOD ITEM
// PUBLIC ROUTE - NO LOGIN REQUIRED
// ======================================================

router.get("/food/:productId", async (req, res) => {
  try {
    const productId = Number(req.params.productId);

    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid food item.",
      });
    }

    const reviews = await Review.find({
      productId,
      status: "approved",
    })
      .populate("user", "name")
      .select("user foodName rating comment adminReply createdAt")
      .sort({ createdAt: -1 });

    const formattedReviews = reviews.map((review) => ({
      id: review._id,
      customerName: review.user?.name || "Customer",
      foodName: review.foodName,
      rating: review.rating,
      comment: review.comment,
      adminReply: review.adminReply || "",
      createdAt: review.createdAt,
    }));

    const totalReviews = formattedReviews.length;

    const averageRating =
      totalReviews > 0
        ? Number(
            (
              formattedReviews.reduce(
                (total, review) => total + review.rating,
                0
              ) / totalReviews
            ).toFixed(1)
          )
        : 0;

    return res.status(200).json({
      success: true,
      totalReviews,
      averageRating,
      reviews: formattedReviews,
    });
  } catch (error) {
    console.error("GET FOOD REVIEWS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch food reviews.",
    });
  }
});

// ======================================================
// CUSTOMER AUTHENTICATION
// ALL ROUTES BELOW THIS LINE REQUIRE LOGIN
// ======================================================

router.use(authenticateToken);

// ======================================================
// GET /api/reviews/eligible-orders
// GET THE LOGGED-IN CUSTOMER'S DELIVERED ORDERS
// ======================================================

router.get("/eligible-orders", async (req, res) => {
  try {
    const orders = await Order.find({
      user: req.userId,
      status: "delivered",
    }).sort({ createdAt: -1 });

    const orderIds = orders.map((order) => order._id);

    const existingReviews = await Review.find({
      user: req.userId,
      orderId: { $in: orderIds },
    }).select("orderId productId status");

    const reviewedItems = new Set(
      existingReviews.map(
        (review) =>
          `${review.orderId.toString()}-${review.productId}`
      )
    );

    const eligibleOrders = orders.map((order) => {
      const orderObject = order.toObject();

      orderObject.items = orderObject.items.map((item) => ({
        ...item,
        alreadyReviewed: reviewedItems.has(
          `${order._id.toString()}-${item.productId}`
        ),
      }));

      return orderObject;
    });

    return res.status(200).json({
      count: eligibleOrders.length,
      orders: eligibleOrders,
    });
  } catch (error) {
    console.error("GET ELIGIBLE ORDERS ERROR:", error);

    return res.status(500).json({
      message: "Unable to fetch eligible orders.",
    });
  }
});

// ======================================================
// POST /api/reviews
// SUBMIT A CUSTOMER REVIEW
// ======================================================

router.post("/", async (req, res) => {
  try {
    const {
      orderId,
      productId,
      rating,
      comment,
    } = req.body;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        message: "Invalid order ID.",
      });
    }

    const numericProductId = Number(productId);

    if (
      !Number.isInteger(numericProductId) ||
      numericProductId <= 0
    ) {
      return res.status(400).json({
        message: "Invalid food item.",
      });
    }

    const numericRating = Number(rating);

    if (
      !Number.isInteger(numericRating) ||
      numericRating < 1 ||
      numericRating > 5
    ) {
      return res.status(400).json({
        message: "Please select a rating between 1 and 5.",
      });
    }

    if (
      typeof comment !== "string" ||
      !comment.trim() ||
      comment.trim().length > 1000
    ) {
      return res.status(400).json({
        message: "Please enter a comment of up to 1000 characters.",
      });
    }

    const order = await Order.findOne({
      _id: orderId,
      user: req.userId,
    });

    if (!order) {
      return res.status(404).json({
        message: "Order not found.",
      });
    }

    if (order.status !== "delivered") {
      return res.status(400).json({
        message: "You can only review delivered orders.",
      });
    }

    const orderedItem = order.items.find(
      (item) => item.productId === numericProductId
    );

    if (!orderedItem) {
      return res.status(400).json({
        message: "This food was not included in your order.",
      });
    }

    const existingReview = await Review.findOne({
      user: req.userId,
      orderId: order._id,
      productId: numericProductId,
    });

    if (existingReview) {
      return res.status(409).json({
        message: "You have already reviewed this food in this order.",
      });
    }

    const review = await Review.create({
      user: req.userId,
      orderId: order._id,
      productId: numericProductId,
      foodName: orderedItem.name,
      rating: numericRating,
      comment: comment.trim(),
      status: "pending",
    });

    return res.status(201).json({
      message: "Review submitted successfully! Waiting for admin approval.",
      review,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: "You have already reviewed this food in this order.",
      });
    }

    console.error("SUBMIT REVIEW ERROR:", error);

    return res.status(500).json({
      message: "Unable to submit review.",
    });
  }
});

module.exports = router;
