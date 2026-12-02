
const express = require("express");
const crypto = require("crypto");

const Order = require("../models/Order");
const User = require("../models/User");
const Food = require("../models/Food");
const Coupon = require("../models/Coupon");

const { authenticateToken } = require("../middleware/authMiddleware");

const router = express.Router();

// ======================================================
// CONFIGURATION
// ======================================================

const IS_SANDBOX = process.env.SSLCOMMERZ_IS_SANDBOX !== "false";

const SSL_BASE_URL = IS_SANDBOX
  ? "https://sandbox.sslcommerz.com"
  : "https://securepay.sslcommerz.com";

const FRONTEND_URL =
  process.env.FRONTEND_URL || "http://localhost:5173";

const BACKEND_URL =
  process.env.BACKEND_URL || "http://localhost:5000";

const DELIVERY_FEE = 30;
const PICKUP_FEE = 0;
const ORDER_TAX = 15;

const MAX_ITEMS = 50;
const MAX_QUANTITY_PER_ITEM = 50;

// ======================================================
// SSLCommerz CREDENTIALS
// ======================================================

function getStoreCredentials() {
  const storeId = process.env.SSLCOMMERZ_STORE_ID;
  const storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD;

  if (!storeId || !storePassword) {
    throw new Error("SSLCommerz credentials are missing.");
  }

  return {
    storeId,
    storePassword,
  };
}

// ======================================================
// FRONTEND REDIRECT
// ======================================================

function redirectToFrontend(res, status, orderId) {
  const url = new URL("/payment-result", FRONTEND_URL);

  url.searchParams.set("status", status);

  if (orderId) {
    url.searchParams.set("orderId", String(orderId));
  }

  return res.redirect(url.toString());
}

// ======================================================
// ADDRESS VALIDATION
// ======================================================

function validateAddress(deliveryAddress) {
  return Boolean(
    deliveryAddress &&
      typeof deliveryAddress.fullName === "string" &&
      deliveryAddress.fullName.trim() &&
      typeof deliveryAddress.phone === "string" &&
      deliveryAddress.phone.trim() &&
      typeof deliveryAddress.address === "string" &&
      deliveryAddress.address.trim()
  );
}

// ======================================================
// GET VERIFIED PRODUCTS FROM MONGODB
// FRONTEND PRICES AND NAMES ARE NEVER TRUSTED
// ======================================================

async function getVerifiedOrderItems(items) {
  if (
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > MAX_ITEMS
  ) {
    throw new Error("INVALID_CART");
  }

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

    if (quantityByProduct.has(productId)) {
      throw new Error("DUPLICATE_PRODUCTS");
    }

    quantityByProduct.set(productId, quantity);
  }

  const productIds = [...quantityByProduct.keys()];

  const foods = await Food.find({
    productId: { $in: productIds },
  }).lean();

  const foodById = new Map(
    foods.map((food) => [food.productId, food])
  );

  const cleanItems = [];

  for (const productId of productIds) {
    const food = foodById.get(productId);

    if (!food) {
      throw new Error("PRODUCT_NOT_FOUND");
    }

    if (food.isAvailable === false) {
      throw new Error("PRODUCT_UNAVAILABLE");
    }

    const price = Number(food.price);

    if (!Number.isFinite(price) || price < 0) {
      throw new Error("INVALID_DATABASE_PRICE");
    }

    cleanItems.push({
      productId: food.productId,
      name: food.name,
      image: food.image || "",
      price,
      quantity: quantityByProduct.get(productId),
    });
  }

  return cleanItems;
}

// ======================================================
// COUPON DISCOUNT
// ======================================================

function calculateDiscount(coupon, subtotal) {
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

  return Math.min(Math.max(0, discount), subtotal);
}

async function getCouponDetails(promoCode, subtotal) {
  const normalizedCode =
    typeof promoCode === "string"
      ? promoCode.trim().toUpperCase()
      : "";

  if (!normalizedCode) {
    return {
      normalizedCode: "",
      discount: 0,
      coupon: null,
    };
  }

  const coupon = await Coupon.findOne({
    code: normalizedCode,
  });

  if (!coupon || !coupon.isActive) {
    throw new Error("INVALID_COUPON");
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

  const discount = calculateDiscount(coupon, subtotal);

  return {
    normalizedCode,
    discount,
    coupon,
  };
}

function getCouponErrorMessage(error) {
  const messages = {
    INVALID_COUPON: "This coupon is invalid or inactive.",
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
// CREATE SSLCommerz PAYMENT SESSION
// POST /api/payments/create
// ======================================================

router.post("/create", authenticateToken, async (req, res) => {
  let order;

  try {
    // Customer-only access

    if (!req.user || req.user.role !== "customer") {
      return res.status(403).json({
        message: "Only customer accounts can make payments.",
      });
    }

    const {
      items,
      deliveryAddress,
      promoCode,
      fulfillment,
    } = req.body;

    // Validate fulfillment

    if (!["delivery", "pickup"].includes(fulfillment)) {
      return res.status(400).json({
        message: "Please select delivery or pickup.",
      });
    }

    // Validate contact/address information

    if (!validateAddress(deliveryAddress)) {
      return res.status(400).json({
        message: "Please provide complete contact details.",
      });
    }

    // Check SSLCommerz credentials before creating order

    const { storeId, storePassword } = getStoreCredentials();

    // Find customer

    const user = await User.findById(req.userId);

    if (!user || user.role !== "customer") {
      return res.status(401).json({
        message: "Customer not found. Please sign in again.",
      });
    }

    // ==================================================
    // VERIFY PRODUCTS USING MONGODB
    // ==================================================

    let cleanItems;

    try {
      cleanItems = await getVerifiedOrderItems(items);
    } catch (error) {
      const messages = {
        INVALID_CART:
          "Your cart is empty or contains too many items.",
        INVALID_PRODUCT_INFORMATION:
          "Invalid product information in your cart.",
        DUPLICATE_PRODUCTS:
          "Duplicate products were found in your cart.",
        PRODUCT_NOT_FOUND:
          "One or more products no longer exist. Please refresh your menu.",
        PRODUCT_UNAVAILABLE:
          "One or more products are currently unavailable.",
        INVALID_DATABASE_PRICE:
          "A product has an invalid price. Please contact support.",
      };

      if (messages[error.message]) {
        return res.status(400).json({
          message: messages[error.message],
        });
      }

      throw error;
    }

    // ==================================================
    // CALCULATE DATABASE-BASED SUBTOTAL
    // ==================================================

    const subtotal = Number(
      cleanItems.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
      ).toFixed(2)
    );

    if (
      !Number.isFinite(subtotal) ||
      subtotal <= 0 ||
      subtotal > 500000
    ) {
      return res.status(400).json({
        message: "Invalid order subtotal.",
      });
    }

    // ==================================================
    // VALIDATE COUPON
    // ==================================================

    let couponDetails;

    try {
      couponDetails = await getCouponDetails(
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
      normalizedCode,
      discount,
    } = couponDetails;

    // ==================================================
    // CALCULATE DELIVERY FEE AND TAX
    // ==================================================

    const deliveryFee =
      fulfillment === "delivery"
        ? DELIVERY_FEE
        : PICKUP_FEE;

    const tax = ORDER_TAX;

    const total = Number(
      (subtotal - discount + deliveryFee + tax).toFixed(2)
    );

    // SSLCommerz transaction amount limits

    if (
      !Number.isFinite(total) ||
      total < 10 ||
      total > 500000
    ) {
      return res.status(400).json({
        message:
          "SSLCommerz supports payments from ৳10 to ৳500,000.",
      });
    }

    // ==================================================
    // CREATE UNIQUE TRANSACTION ID
    // ==================================================

    const transactionId = `FC${Date.now()}${crypto
      .randomBytes(4)
      .toString("hex")}`.slice(0, 30);

    // ==================================================
    // CREATE PENDING ORDER
    // ==================================================

    order = await Order.create({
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

      paymentMethod: "sslcommerz",
      paymentGateway: "SSLCommerz",
      transactionId,
      paymentInitiatedAt: new Date(),

      promoCode: normalizedCode,

      subtotal,
      discount,
      deliveryFee,
      tax,
      total,

      status: "placed",
      paymentStatus: "pending",
      couponUsageRecorded: false,
    });

    // ==================================================
    // PREPARE SSLCOMMERZ REQUEST
    // ==================================================

    const paymentData = new URLSearchParams({
      store_id: storeId,
      store_passwd: storePassword,

      total_amount: total.toFixed(2),
      currency: "BDT",
      tran_id: transactionId,

      success_url: `${BACKEND_URL}/api/payments/success`,
      fail_url: `${BACKEND_URL}/api/payments/fail`,
      cancel_url: `${BACKEND_URL}/api/payments/cancel`,
      ipn_url: `${BACKEND_URL}/api/payments/ipn`,

      product_name: "FourCheez Food Order",
      product_category: "Food",
      product_profile: "general",

      cus_name:
        user.name || deliveryAddress.fullName.trim(),

      cus_email:
        user.email || "customer@fourcheez.com",

      cus_add1: deliveryAddress.address.trim(),
      cus_city: "Khulna",
      cus_postcode: "9100",
      cus_country: "Bangladesh",
      cus_phone: deliveryAddress.phone.trim(),

      ship_name: deliveryAddress.fullName.trim(),
      ship_add1: deliveryAddress.address.trim(),
      ship_city: "Khulna",
      ship_postcode: "9100",
      ship_country: "Bangladesh",

      value_a: String(order._id),
    });

    // ==================================================
    // REQUEST PAYMENT SESSION
    // ==================================================

    const sslResponse = await fetch(
      `${SSL_BASE_URL}/gwprocess/v4/api.php`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: paymentData,
        signal: AbortSignal.timeout(20000),
      }
    );

    let gatewayResult;

    try {
      gatewayResult = await sslResponse.json();
    } catch {
      throw new Error(
        "SSLCommerz returned an invalid response. Payment status requires checking."
      );
    }

    if (
      !sslResponse.ok ||
      gatewayResult.status !== "SUCCESS" ||
      !gatewayResult.GatewayPageURL
    ) {
      console.error(
        "SSLCOMMERZ SESSION ERROR:",
        gatewayResult
      );

      // The gateway explicitly rejected session creation.

      order.paymentStatus = "failed";
      await order.save();

      return res.status(502).json({
        message:
          gatewayResult.failedreason ||
          "Unable to create an SSLCommerz payment session. Please try again.",
      });
    }

    // Save gateway session information

    order.sslSessionKey = gatewayResult.sessionkey || "";

    await order.save();

    return res.status(201).json({
      success: true,
      message: "Payment session created.",
      orderId: order._id,
      paymentUrl: gatewayResult.GatewayPageURL,
    });
  } catch (error) {
    console.error("CREATE PAYMENT ERROR:", error);

    // IMPORTANT:
    // If the gateway request times out or the network
    // connection fails, we cannot be certain whether
    // SSLCommerz created a session.
    //
    // Keep the order pending so payment can be reconciled.
    // Do not automatically mark it failed here.

    return res.status(500).json({
      message:
        "Unable to confirm payment session creation. Please check your order status before trying again.",
      orderId: order?._id || undefined,
    });
  }
});

// ======================================================
// VALIDATE TRANSACTION DIRECTLY WITH SSLCOMMERZ
// ======================================================

async function validateSSLTransaction(valId) {
  const { storeId, storePassword } = getStoreCredentials();

  const validationUrl = new URL(
    `${SSL_BASE_URL}/validator/api/validationserverAPI.php`
  );

  validationUrl.searchParams.set("val_id", valId);
  validationUrl.searchParams.set("store_id", storeId);
  validationUrl.searchParams.set("store_passwd", storePassword);
  validationUrl.searchParams.set("format", "json");
  validationUrl.searchParams.set("v", "1");

  const response = await fetch(validationUrl, {
    signal: AbortSignal.timeout(20000),
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error("SSLCommerz validation request failed.");
  }

  return result;
}

// ======================================================
// RECORD COUPON USAGE ONCE AFTER VERIFIED PAYMENT
// ======================================================

async function recordCouponUsage(order) {
  if (!order.promoCode || order.couponUsageRecorded) {
    return;
  }

  // Claim this order's coupon usage.

  const claimedOrder = await Order.findOneAndUpdate(
    {
      _id: order._id,
      couponUsageRecorded: { $ne: true },
    },
    {
      $set: {
        couponUsageRecorded: true,
      },
    },
    {
      new: true,
    }
  );

  if (!claimedOrder) {
    return;
  }

  // Increment coupon usage if the coupon is still active
  // and has not reached its limit.

  const coupon = await Coupon.findOneAndUpdate(
    {
      code: order.promoCode,
      isActive: true,
      $or: [
        { usageLimit: null },
        { usageLimit: { $exists: false } },
        {
          $expr: {
            $lt: [
              { $ifNull: ["$usedCount", 0] },
              "$usageLimit",
            ],
          },
        },
      ],
    },
    {
      $inc: {
        usedCount: 1,
      },
    },
    {
      new: true,
    }
  );

  if (!coupon) {
    // Payment remains successful even if coupon usage
    // could not be recorded after the payment.

    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          couponUsageRecorded: false,
        },
      }
    );

    console.error(
      "COUPON USAGE COULD NOT BE RECORDED:",
      order.promoCode,
      order._id
    );
  }
}

// ======================================================
// VERIFY AND PROCESS SUCCESSFUL PAYMENT
// ======================================================

async function processSuccessfulPayment(data) {
  const valId = data.val_id;
  const transactionId = data.tran_id;

  if (!valId || !transactionId) {
    throw new Error(
      "Missing SSLCommerz validation information."
    );
  }

  const order = await Order.findOne({
    transactionId,
  });

  if (!order) {
    throw new Error(
      "Order not found for this transaction."
    );
  }

  if (order.paymentMethod !== "sslcommerz") {
    throw new Error("Invalid payment method.");
  }

  // Already paid: don't process the same payment twice.

  if (order.paymentStatus === "paid") {
    return order;
  }

  // Always verify directly with SSLCommerz.

  const validation = await validateSSLTransaction(valId);

  const validationStatus = String(
    validation.status || ""
  ).toUpperCase();

  const validStatus = [
    "VALID",
    "VALIDATED",
  ].includes(validationStatus);

  const correctTransaction =
    String(validation.tran_id || "") ===
    String(order.transactionId);

  const validationAmount = Number(validation.amount);

  const correctAmount =
    Number.isFinite(validationAmount) &&
    validationAmount.toFixed(2) ===
      Number(order.total).toFixed(2);

  const currency = String(
    validation.currency ||
      validation.currency_type ||
      ""
  ).toUpperCase();

  const correctCurrency = currency === "BDT";

  if (
    !validStatus ||
    !correctTransaction ||
    !correctAmount ||
    !correctCurrency
  ) {
    throw new Error(
      "SSLCommerz payment verification failed."
    );
  }

  // Update payment only after successful verification.

  const updatedOrder = await Order.findOneAndUpdate(
    {
      _id: order._id,
      paymentStatus: "pending",
    },
    {
      $set: {
        paymentStatus: "paid",
        validationId: validation.val_id || valId,
        bankTransactionId:
          validation.bank_tran_id || "",
        paymentGateway: "SSLCommerz",
      },
    },
    {
      new: true,
    }
  );

  // Handle another callback completing the update first.

  const finalOrder =
    updatedOrder ||
    await Order.findById(order._id);

  if (
    !finalOrder ||
    finalOrder.paymentStatus !== "paid"
  ) {
    throw new Error(
      "Unable to update verified payment status."
    );
  }

  // Record coupon usage after verified payment.

  await recordCouponUsage(finalOrder);

  return finalOrder;
}

// ======================================================
// SUCCESS CALLBACK
// ======================================================

router.all("/success", async (req, res) => {
  try {
    const data = {
      ...req.query,
      ...req.body,
    };

    const order = await processSuccessfulPayment(data);

    return redirectToFrontend(
      res,
      "success",
      order._id
    );
  } catch (error) {
    console.error(
      "PAYMENT SUCCESS CALLBACK ERROR:",
      error
    );

    return redirectToFrontend(
      res,
      "verification_failed"
    );
  }
});

// ======================================================
// FAILURE CALLBACK
// ======================================================

router.all("/fail", async (req, res) => {
  // Do not mark the order failed from an unauthenticated
  // browser callback alone.

  console.log(
    "SSLCOMMERZ FAILURE CALLBACK:",
    req.body.tran_id || req.query.tran_id || "Unknown"
  );

  return redirectToFrontend(res, "failed");
});

// ======================================================
// CANCEL CALLBACK
// ======================================================

router.all("/cancel", async (req, res) => {
  // Leave order pending until payment status is reconciled.

  console.log(
    "SSLCOMMERZ CANCEL CALLBACK:",
    req.body.tran_id || req.query.tran_id || "Unknown"
  );

  return redirectToFrontend(res, "cancelled");
});

// ======================================================
// IPN: SERVER-TO-SERVER PAYMENT NOTIFICATION
// POST /api/payments/ipn
// ======================================================

router.post("/ipn", async (req, res) => {
  try {
    const order = await processSuccessfulPayment(req.body);

    return res.status(200).json({
      success: true,
      message: "Payment notification validated.",
      orderId: order._id,
    });
  } catch (error) {
    console.error(
      "SSLCOMMERZ IPN ERROR:",
      error
    );

    return res.status(400).json({
      message:
        "Payment notification could not be validated.",
    });
  }
});

module.exports = router;
