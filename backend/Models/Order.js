
const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema(
  {
    productId: {
      type: Number,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    image: {
      type: String,
      default: "",
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    items: {
      type: [orderItemSchema],
      required: true,
      validate: {
        validator: (items) =>
          Array.isArray(items) && items.length > 0,
        message: "An order must contain at least one item",
      },
    },

    // DELIVERY OR PICKUP
    fulfillment: {
      type: String,
      enum: ["delivery", "pickup"],
      default: "delivery",
      required: true,
    },

    deliveryAddress: {
      fullName: {
        type: String,
        required: true,
        trim: true,
      },
      phone: {
        type: String,
        required: true,
        trim: true,
      },
      address: {
        type: String,
        required: true,
        trim: true,
      },
      area: {
        type: String,
        default: "",
        trim: true,
      },
      instructions: {
        type: String,
        default: "",
        trim: true,
      },
    },

    paymentMethod: {
      type: String,
      enum: [
        "cash_on_delivery",
        "bkash",
        "nagad",
        "card",
        "sslcommerz",
      ],
      required: true,
    },

    paymentGateway: {
      type: String,
      default: "",
    },

    transactionId: {
      type: String,
      default: "",
      index: true,
    },

    sslSessionKey: {
      type: String,
      default: "",
    },

    validationId: {
      type: String,
      default: "",
    },

    bankTransactionId: {
      type: String,
      default: "",
    },

    paymentInitiatedAt: {
      type: Date,
      default: null,
    },

    couponUsageRecorded: {
      type: Boolean,
      default: false,
    },

    promoCode: {
      type: String,
      default: "",
      trim: true,
      uppercase: true,
    },

    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },

    discount: {
      type: Number,
      default: 0,
      min: 0,
    },

    deliveryFee: {
      type: Number,
      default: 30,
      min: 0,
    },

    tax: {
      type: Number,
      default: 15,
      min: 0,
    },

    total: {
      type: Number,
      required: true,
      min: 0,
    },

    status: {
      type: String,
      enum: [
        "placed",
        "confirmed",
        "preparing",
        "out_for_delivery",
        "delivered",
        "cancelled",
      ],
      default: "placed",
    },

    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed"],
      default: "pending",
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Order", orderSchema);
