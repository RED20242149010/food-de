
const express = require("express");
const mongoose = require("mongoose");

const Order = require("../models/Order");
const Food = require("../models/Food");
const User = require("../models/User");
const Coupon = require("../models/Coupon");

const {
  authenticateToken,
} = require("../middleware/authMiddleware");

const router = express.Router();

// ======================================================
// ORDER CONFIGURATION
// ======================================================

const DELIVERY_FEE = 30;
const PICKUP_FEE = 0;
const ORDER_TAX = 15;

const MAX_ITEMS = 50;
const MAX_QUANTITY_PER_ITEM = 50;

// ======================================================
// PROTECT ALL ORDER ROUTES
// ONLY CUSTOMER ACCOUNTS CAN USE THESE ROUTES
// ======================================================

router.use(authenticateToken);

router.use((req, res, next) => {
  if (!req.user || req.user.role !== "customer") {
    return res.status(403).json({
      message:
        "Access denied. Only customer accounts can use ordering services.",
    });
  }

  next();
});

// ======================================================
// HELPER: NORMALIZE FULFILLMENT
// ======================================================

function getFulfillment(value) {
  if (value === undefined || value === null || value === "") {
    return "delivery";
  }

  if (value !== "delivery" && value !== "pickup") {
    return null;
  }

  return value;
}

// ======================================================
// HELPER: VALIDATE ADDRESS
// ======================================================

function validateAddress(deliveryAddress) {
  if (
    !deliveryAddress ||
    typeof deliveryAddress.fullName !== "string" ||
    !deliveryAddress.fullName.trim() ||
    typeof deliveryAddress.phone !== "string" ||
    !deliveryAddress.phone.trim() ||
    typeof deliveryAddress.address !== "string" ||
    !deliveryAddress.address.trim()
  ) {
    return false;
  }

  return true;
}

// ======================================================
// HELPER: GET REAL PRODUCTS FROM DATABASE
// NEVER TRUST FRONTEND PRODUCT PRICES
// ======================================================

async function getVerifiedOrderItems(items) {
  if (
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > MAX_ITEMS
  ) {
    throw new Error("INVALID_CART");
  }

  const requestedItems = [];
  const quantityByProduct = new Map();

  for (const item of items) {
    const productId = Number(item.productId);
    const quantity = Number(item.quantity);

    if (
      !Number.isInteger(productId) ||
      productId <= 0 ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY_PER_ITEM
    ) {
      throw new Error("INVALID_PRODUCT_INFORMATION");
    }

    const existingQuantity =
      quantityByProduct.get(productId) || 0;

    const combinedQuantity = existingQuantity + quantity;

    if (combinedQuantity > MAX_QUANTITY_PER_ITEM) {
      throw new Error("INVALID_PRODUCT_QUANTITY");
    }

    quantityByProduct.set(productId, combinedQuantity);
  }

  const productIds = [...quantityByProduct.keys()];

  const foods = await Food.find({
    productId: { $in: productIds },
  }).lean();

  const foodById = new Map(
    foods.map((food) => [food.productId, food])
  );

  for (const productId of productIds) {
    const food = foodById.get(productId);

    if (!food) {
      throw new Error("PRODUCT_NOT_FOUND");
    }

    if (food.isAvailable === false) {
      throw new Error("PRODUCT_UNAVAILABLE");
    }

    const quantity = quantityByProduct.get(productId);

    if (
      !Number.isFinite(Number(food.price)) ||
      Number(food.price) < 0
    ) {
      throw new Error("INVALID_DATABASE_PRICE");
    }

    requestedItems.push({
      productId: food.productId,
      name: food.name,
      image: food.image || "",
      price: Number(food.price),
      quantity,
    });
  }

  return requestedItems;
}

// ======================================================
// HELPER: CALCULATE COUPON DISCOUNT
// ======================================================

async function calculateCouponDiscount(promoCode, subtotal) {
  const normalizedCode =
    typeof promoCode === "string"
      ? promoCode.trim().toUpperCase()
      : "";

  if (!normalizedCode) {
    return {
      discount: 0,
      coupon: null,
      normalizedCode: "",
    };
  }

  const coupon = await Coupon.findOne({
    code: normalizedCode,
  });

  if (!coupon) {
    throw new Error("INVALID_COUPON");
  }

  if (!coupon.isActive) {
    throw new Error("COUPON_INACTIVE");
  }

  if (
    !coupon.expiryDate ||
    new Date(coupon.expiryDate).getTime() <= Date.now()
  ) {
    throw new Error("COUPON_EXPIRED");
  }

  if (
    coupon.usageLimit !== null &&
    coupon.usageLimit !== undefined &&
    coupon.usedCount >= coupon.usageLimit
  ) {
    throw new Error("COUPON_LIMIT_REACHED");
  }

  if (subtotal < Number(coupon.minOrderAmount || 0)) {
    throw new Error("COUPON_MINIMUM_NOT_MET");
  }

  let discount = 0;

  if (coupon.discountType === "percentage") {
    discount =
      (subtotal * Number(coupon.discountValue)) / 100;
  } else if (coupon.discountType === "fixed") {
    discount = Number(coupon.discountValue);
  } else {
    throw new Error("INVALID_COUPON_TYPE");
  }

  if (
    coupon.maxDiscount !== null &&
    coupon.maxDiscount !== undefined
  ) {
    discount = Math.min(
      discount,
      Number(coupon.maxDiscount)
    );
  }

  discount = Math.min(
    Math.max(0, discount),
    subtotal
  );

  return {
    discount,
    coupon,
    normalizedCode,
  };
}

// ======================================================
// HELPER: COUPON ERROR RESPONSE
// ======================================================

function getCouponErrorMessage(error) {
  const messages = {
    INVALID_COUPON: "Invalid coupon code.",
    COUPON_INACTIVE: "This coupon is inactive.",
    COUPON_EXPIRED: "This coupon has expired.",
    COUPON_LIMIT_REACHED:
      "This coupon has reached its usage limit.",
    COUPON_MINIMUM_NOT_MET:
      "Your order does not meet the minimum amount for this coupon.",
    INVALID_COUPON_TYPE:
      "This coupon has an invalid discount configuration.",
  };

  return messages[error.message] || null;
}

// ======================================================
// POST /api/orders/validate-coupon
// VALIDATE COUPON BEFORE ORDERING
// This endpoint previews the discount.
// Final discount is recalculated from database prices
// when the order is placed.
// ======================================================

router.post("/validate-coupon", async (req, res) => {
  try {
    const { promoCode, subtotal } = req.body;

    const orderSubtotal = Number(subtotal);

    if (
      !Number.isFinite(orderSubtotal) ||
      orderSubtotal <= 0
    ) {
      return res.status(400).json({
        message: "Invalid order subtotal.",
      });
    }

    const result = await calculateCouponDiscount(
      promoCode,
      orderSubtotal
    );

    if (!result.normalizedCode) {
      return res.status(400).json({
        message: "Please enter a coupon code.",
      });
    }

    return res.status(200).json({
      message: "Coupon applied successfully!",
      coupon: {
        code: result.coupon.code,
        discountType: result.coupon.discountType,
        discountValue: result.coupon.discountValue,
      },
      discount: result.discount,
    });
  } catch (error) {
    const message = getCouponErrorMessage(error);

    if (message) {
      return res.status(400).json({ message });
    }

    console.error("VALIDATE COUPON ERROR:", error);

    return res.status(500).json({
      message: "Unable to validate coupon.",
    });
  }
});

// ======================================================
// POST /api/orders
// PLACE A CASH ON DELIVERY ORDER
//
// ONLINE PAYMENTS MUST USE:
// POST /api/payments/create
// ======================================================

router.post("/", async (req, res) => {
  let session;

  try {
    const {
      items,
      deliveryAddress,
      paymentMethod,
      promoCode,
    } = req.body;

    const fulfillment = getFulfillment(req.body.fulfillment);

    // Validate fulfillment

    if (!fulfillment) {
      return res.status(400).json({
        message: "Invalid delivery or pickup option.",
      });
    }

    // Validate address/contact information.
    // The current checkout supplies contact information
    // for both delivery and pickup.

    if (!validateAddress(deliveryAddress)) {
      return res.status(400).json({
        message:
          "Please provide your name, phone number, and address or pickup details.",
      });
    }

    // Only COD is allowed on this route.

    if (paymentMethod !== "cash_on_delivery") {
      return res.status(400).json({
        message:
          "Online payments must be completed through SSLCommerz. Please use the online payment option at checkout.",
      });
    }

    // Verify customer

    const user = await User.findById(req.userId);

    if (!user || user.role !== "customer") {
      return res.status(401).json({
        message: "Customer account not found. Please log in again.",
      });
    }

    // Get authoritative product information from MongoDB

    let cleanItems;

    try {
      cleanItems = await getVerifiedOrderItems(items);
    } catch (error) {
      const messages = {
        INVALID_CART: "Your cart is empty or contains too many items.",
        INVALID_PRODUCT_INFORMATION:
          "Invalid product information in your cart.",
        INVALID_PRODUCT_QUANTITY:
          "The requested quantity is too high.",
        PRODUCT_NOT_FOUND:
          "One or more products no longer exist. Please refresh your menu.",
        PRODUCT_UNAVAILABLE:
          "One or more products are currently unavailable.",
        INVALID_DATABASE_PRICE:
          "A product has an invalid price. Please contact support.",
      };

      const message = messages[error.message];

      if (message) {
        return res.status(400).json({ message });
      }

      throw error;
    }

    // Calculate subtotal using DATABASE prices

    const subtotal = cleanItems.reduce(
      (total, item) =>
        total + item.price * item.quantity,
      0
    );

    if (
      !Number.isFinite(subtotal) ||
      subtotal <= 0 ||
      subtotal > 500000
    ) {
      return res.status(400).json({
        message: "Invalid order amount.",
      });
    }

    // Validate and calculate coupon

    let couponResult;

    try {
      couponResult = await calculateCouponDiscount(
        promoCode,
        subtotal
      );
    } catch (error) {
      const message = getCouponErrorMessage(error);

      if (message) {
        return res.status(400).json({ message });
      }

      throw error;
    }

    const {
      discount,
      coupon: appliedCoupon,
      normalizedCode,
    } = couponResult;

    // Delivery and pickup fees

    const deliveryFee =
      fulfillment === "delivery"
        ? DELIVERY_FEE
        : PICKUP_FEE;

    const tax = ORDER_TAX;

    const total =
      subtotal - discount + deliveryFee + tax;

    if (
      !Number.isFinite(total) ||
      total < 0 ||
      total > 500000
    ) {
      return res.status(400).json({
        message: "Invalid final order amount.",
      });
    }

    // ==================================================
    // SAVE ORDER AND UPDATE COUPON ATOMICALLY
    // ==================================================

    session = await mongoose.startSession();

    let savedOrder;

    await session.withTransaction(async () => {
      // Recheck and reserve coupon usage inside transaction.

      if (appliedCoupon) {
        const couponConditions = {
          _id: appliedCoupon._id,
          isActive: true,
          expiryDate: { $gt: new Date() },
        };

        if (
          appliedCoupon.usageLimit !== null &&
          appliedCoupon.usageLimit !== undefined
        ) {
          couponConditions.$expr = {
            $lt: ["$usedCount", "$usageLimit"],
          };
        }

        const updatedCoupon =
          await Coupon.findOneAndUpdate(
            couponConditions,
            {
              $inc: {
                usedCount: 1,
              },
            },
            {
              new: true,
              session,
            }
          );

        if (!updatedCoupon) {
          throw new Error("COUPON_UNAVAILABLE");
        }
      }

      const orderData = {
        user: req.userId,

        items: cleanItems,

        fulfillment,

        deliveryAddress: {
          fullName: deliveryAddress.fullName.trim(),
          phone: deliveryAddress.phone.trim(),
          address: deliveryAddress.address.trim(),
          area:
            typeof deliveryAddress.area === "string"
              ? deliveryAddress.area.trim()
              : "",
          instructions:
            typeof deliveryAddress.instructions === "string"
              ? deliveryAddress.instructions.trim()
              : "",
        },

        paymentMethod: "cash_on_delivery",

        promoCode: normalizedCode,

        subtotal,
        discount,
        deliveryFee,
        tax,
        total,

        status: "placed",
        paymentStatus: "pending",
      };

      const createdOrders = await Order.create(
        [orderData],
        { session }
      );

      savedOrder = createdOrders[0];
    });

    return res.status(201).json({
      success: true,
      message: "Order placed successfully!",
      order: savedOrder,
      subtotal,
      discount,
      deliveryFee,
      tax,
      total,
    });
  } catch (error) {
    if (error.message === "COUPON_UNAVAILABLE") {
      return res.status(400).json({
        message:
          "This coupon is no longer available. Please try again.",
      });
    }

    console.error("PLACE ORDER ERROR:", error);

    return res.status(500).json({
      message: "Unable to place order.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
});

// ======================================================
// GET /api/orders
// GET ALL ORDERS FOR LOGGED-IN CUSTOMER
// ======================================================

router.get("/", async (req, res) => {
  try {
    const orders = await Order.find({
      user: req.userId,
    }).sort({ createdAt: -1 });

    return res.json({
      count: orders.length,
      orders,
    });
  } catch (error) {
    console.error("GET ORDERS ERROR:", error);

    return res.status(500).json({
      message: "Unable to fetch orders.",
    });
  }
});

// ======================================================
// GET /api/orders/:id
// GET ONE ORDER
// ======================================================

router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid order ID.",
      });
    }

    const order = await Order.findOne({
      _id: id,
      user: req.userId,
    });

    if (!order) {
      return res.status(404).json({
        message: "Order not found.",
      });
    }

    return res.json({
      order,
    });
  } catch (error) {
    console.error("GET SINGLE ORDER ERROR:", error);

    return res.status(500).json({
      message: "Unable to fetch order.",
    });
  }
});

// ======================================================
// PATCH /api/orders/:id/cancel
// CANCEL AN ORDER
// ======================================================

router.patch("/:id/cancel", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid order ID.",
      });
    }

    const order = await Order.findOne({
      _id: id,
      user: req.userId,
    });

    if (!order) {
      return res.status(404).json({
        message: "Order not found.",
      });
    }

    if (order.status !== "placed") {
      return res.status(400).json({
        message: "This order can no longer be cancelled.",
      });
    }

    // Do not cancel while SSLCommerz is processing.

    if (
      order.paymentMethod === "sslcommerz" &&
      order.paymentStatus === "pending"
    ) {
      return res.status(400).json({
        message:
          "Your online payment is still pending. Please wait for the payment result before cancelling.",
      });
    }

    // Paid online orders need a refund process.

    if (
      order.paymentMethod === "sslcommerz" &&
      order.paymentStatus === "paid"
    ) {
      return res.status(400).json({
        message:
          "This online order has already been paid. Please contact support for cancellation and refund assistance.",
      });
    }

    // Conditional update prevents two cancellation requests
    // from changing the same order unexpectedly.

    const updatedOrder = await Order.findOneAndUpdate(
      {
        _id: id,
        user: req.userId,
        status: "placed",
      },
      {
        $set: {
          status: "cancelled",
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!updatedOrder) {
      return res.status(400).json({
        message:
          "This order has already been updated and can no longer be cancelled.",
      });
    }

    return res.json({
      success: true,
      message: "Order cancelled successfully!",
      order: updatedOrder,
    });
  } catch (error) {
    console.error("CANCEL ORDER ERROR:", error);

    return res.status(500).json({
      message: "Unable to cancel order.",
    });
  }
});

// ======================================================
// EXPORT ROUTER
// ======================================================

module.exports = router;
